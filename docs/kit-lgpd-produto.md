# Kit LGPD do produto e roteiro para virar um aplicativo vendável

> **Documento de planejamento.** Criado em 28/11/2026 a pedido do usuário. **Não é parecer jurídico**: a redação final dos documentos
> legais (licença, termos, cláusulas) deve passar por advogado antes da primeira venda. **Do roteiro abaixo, só as Fases 1 e 7 (e a versão inicial somente de leitura da Fase 5, em 15/12/2026)
> foram implementadas** (aviso nos campos livres; nenhuma telemetria, formalizada em teste); as demais não. Cada fase só começa com **autorização expressa do usuário**, uma de cada vez,
> com testes, backup e commit sob aprovação, como mandam as regras do projeto.


> **Atualização de 22/12/2026 (prevalece sobre o texto abaixo):** os resultados consultados não são mais gravados nem exportados (sem
> Excel; caches do IBGE só em memória). Arquivos já existentes não foram apagados nem migrados: planilhas antigas em `exportacoes/`
> continuam com o aviso de 90 dias, e `cache/` antigo fica sem uso. Novo arquivo local no pacote:
> `%LOCALAPPDATA%\ConsultaPrefeituras\registro\aplicativo.log` (mensagens do iniciador e falhas do Node; pode conter caminhos com o nome
> do usuário do Windows). Conferências manuais, seleção e preferências não mudaram. Revisão jurídica continua pendente.


> **0.8.1 (23/12/2026):** a conferência manual saiu do servidor (rotas e gravação apagadas). Este aplicativo não grava, altera nem
> apaga mais esses registros. A busca de dados pessoais continua lendo (só leitura) um arquivo antigo, se existir, e gravando o
> relatório dela. Trechos deste documento sobre salvar, limite de revisões, cópias e quarentena das conferências são histórico.
> Candidato 0.8.1 gerado e testado isolado, não instalado: `dist-portatil/entrega-0.8.1/`.

## 1. Decisões já tomadas

| Data | Decisão |
|---|---|
| 28/11/2026 | **Modelo de entrega A: instalado no computador do cliente** (como hoje, `127.0.0.1`). Nada de nuvem por enquanto. |
| 28/11/2026 | **Uso interno agora, venda depois.** Hoje a resposta de LGPD é a de uso interno; a política será revista antes de vender. |
| 28/11/2026 | **Implementar aos poucos** as funcionalidades da seção 4, para o projeto virar um aplicativo vendável. |
| 28/11/2026 | Cotas do Google no console do projeto interno: **100 por dia e 100 por minuto** (são do projeto, compartilhadas por todos os computadores da empresa; o limite de 300/mês é de cada computador). |
| 28/11/2026 | **Instalação independente em cada computador, sem servidor central.** Dados, histórico, exportações, lote/fila e contador de 300/mês são **locais a cada instalação**; dez instalações podem chegar a **3.000 consultas no mês** pelo limite local. |
| 28/11/2026 | **Cada empresa cliente usa o próprio projeto e a própria conta de faturamento do Google Cloud**, e **todas as instalações dela usam a mesma chave da empresa**. **O instalador não inclui a chave de teste nem qualquer chave da nossa conta.** |
| 28/11/2026 | **Não usar backup externo.** Consequência: falha, roubo ou perda do computador pode causar **perda irreversível** dos dados daquela instalação. Os textos que recomendavam cópia em outro local foram revistos em 30/11/2026 (ver Fase 4, "Divergência a resolver"). |
| 28/11/2026 | **Retenção local aprovada para orientar a implementação** (Fase 4): exportações e quarentena com aviso aos 90 dias e exclusão só manual e confirmada; 50 cópias + 1 por dia por 30 dias; histórico sem poda e bloqueio a 1.000 revisões; não lembrar o nome no navegador; sem registro de exclusões nesta fase; revisão jurídica antes de qualquer exclusão. **Nada implementado.** |

### 1.1 Consequências da instalação independente

- **Nada é compartilhado pela empresa:** cada instalação tem **o seu histórico e a sua fila**; uma não vê as conferências da outra.
- **Sem login, a identidade do operador não é verificada** (o responsável é autodeclarado). A Fase 2 resolve isso **em cada instalação**.
- **Sem backup externo** (decisão do usuário), **falha, roubo ou perda do computador pode causar a perda dos dados** daquela
  instalação. As **cópias locais de recuperação** (50 das conferências, 20 do contador) ficam no mesmo disco: ajudam se um arquivo for
  corrompido, mas **não protegem contra a perda do equipamento**.
- **Cotas do Google são do projeto da empresa**, compartilhadas por todos os computadores dela (que usam a mesma chave); **não se
  separam por computador nem por chave**. A **cota diária do projeto pode bloquear chamadas mesmo quando um computador ainda tem saldo
  mensal** no contador local.
- **Ritmo:** **7,5 s entre consultas em cada computador** (8 por minuto, uma de cada vez). Premissa: até 10 instalações ativas por
  empresa no mesmo projeto = 80 por minuto, com margem sob a cota compartilhada de 100. **Não controla a cota diária compartilhada**
  (100/dia), que deve ser acompanhada no Google Cloud. Detalhes em `docs/app-web-etapa-06.md`.

## 2. Quem é quem na LGPD no Modelo A

- **O cliente é o controlador** dos dados que ele registra no aplicativo (conferências, nomes de responsáveis, exportações).
- **Nós somos fornecedores do software** e **não recebemos nenhum dado**: o aplicativo roda no computador do cliente e não envia nada
  para nós.
- **Suporte:** por padrão, **sem acesso aos dados do cliente**. Se algum dia houver suporte com acesso remoto aos dados, passamos a ser
  **operadores** durante esse acesso e será preciso uma **cláusula de tratamento de dados** no contrato (documento D4 abaixo).
- **Uso interno (hoje):** a LGPD vale também para a nossa empresa (a exceção de "uso pessoal" é só para pessoa física, com fins
  particulares e não econômicos).
- **Dados pessoais — o que o fluxo prevê e o que pode ser digitado** *(corrigido em 01/12/2026; antes este texto dizia que o nome de
  quem conferiu era "o único dado pessoal")*:
  - **Previsto no fluxo:** o aplicativo **solicita o nome do responsável** pela conferência, e esse nome **fica registrado** na
    conferência, no histórico, nas cópias de recuperação e nas exportações. Sem login, o nome digitado **não comprova a identidade**
    de quem fez a conferência.
  - **Campos de texto livre** (observações, fonte, endereço da página, tipo e descrição das ocorrências e os motivos) **aceitam qualquer
    texto**: o aplicativo **não bloqueia** dados pessoais ou sensíveis. Os avisos junto a cada campo (Fase 1) **apenas orientam**, e o
    alerta na tela (08/12/2026) só reconhece o **formato** de CPF, e-mail e telefone (não reconhece nomes, endereços nem dados
    sensíveis, e pode errar). Por isso esses campos **podem acabar contendo dados pessoais ou sensíveis de terceiros**, que podem
    aparecer nos registros, no histórico, nas cópias, na quarentena e nas exportações.
  - Ou seja: o nome do responsável é o dado pessoal **previsto**, mas **não necessariamente o único** que pode existir nos arquivos.
    Detalhes em `docs/lgpd-revisao-retencao-para-juridico.md`, seção 1.

## 3. Documentos do kit (acompanham o produto)

| # | Documento | Para quê | Situação | Depende de |
|---|---|---|---|---|
| D1 | **Ficha de dados** (o que o sistema guarda, onde e por quanto tempo) | O cliente saber o que controla | **Rascunho pronto**: `docs/lgpd-rascunho-inventario-de-dados.md` (precisa virar versão para cliente) | Fases 1 a 6 mudam o conteúdo |
| D2 | **Guia de configuração segura** | HTTPS (se usar em rede), permissões, chave do Google, cotas; e o aviso de que **não há backup externo** (os dados e as cópias ficam só no computador, sem proteção contra perda do equipamento) | A escrever | Fase 8 (instalador) |
| D3 | **Licença e termos de uso** | Direitos de uso, limites, **isenção sobre a exatidão das fontes públicas**, regra do Google | A escrever **com advogado** | Decisão comercial |
| D4 | **Cláusula de tratamento de dados** | Só se houver suporte com acesso aos dados | Só se necessário | Decisão sobre suporte |
| D5 | **Segurança e incidentes** | Como o produto protege os dados e como o cliente nos avisa de uma falha | A escrever | Fases 2 e 7 |

## 4. Roteiro das funcionalidades (aos poucos)

Tamanho relativo: **P** (pequena, uma etapa curta), **M** (média), **G** (grande, várias etapas). Não há datas: a ordem e o ritmo são
decisão do usuário. Cada fase termina com testes unitários, documentação, backup e commit aprovado.

### Fase 1 — Aviso nos campos livres (P) — **IMPLEMENTADA em 28/11/2026**
- **O quê:** nos campos "observações", "motivo da alteração" e descrições de ocorrência, mostrar "Não registre dados pessoais de terceiros
  (nome, CPF, telefone, e-mail)". Opcional depois: alerta (não bloqueio) se o texto parecer CPF, e-mail ou telefone.
- **Por quê:** minimização (guardar só o necessário).
- **Pronto quando:** o aviso aparece na tela e na aba "Fontes e notas" do Excel; testes da tela e do validador.
- **Como ficou:**
  - Aviso visível logo abaixo de **cada campo de texto livre gravado** na conferência manual do Transferegov (9 controles), ligado ao
    campo para leitores de tela (`aria-describedby`), em `src/app/public/manual.js` (estilo `.aviso-dados` em `estilo.css`):
    observações, fonte ou página consultada, endereço (URL), tipo e descrição de cada ocorrência, motivo de não ter confirmado,
    motivo da retirada, e os dois campos de responsável (conferência e retirada, com aviso próprio: "só o nome de quem conferiu").
  - Texto principal: "Não registre dados pessoais de terceiros (nome, CPF, telefone, e-mail, endereço) nem dados sensíveis (saúde,
    religião, opinião política etc.). Escreva só o necessário para a conferência." Versões curtas para o tipo da ocorrência e a URL.
  - **Só orienta:** não bloqueia o preenchimento nem o envio, o validador não mudou, e **registros já gravados não foram alterados,
    apagados nem anonimizados**; o histórico e os quatro estados continuam iguais.
  - Excel: linha "Dados pessoais nos textos livres" na seção da conferência manual da aba "Fontes e notas".
  - Testes: `tests/unitarios/manual-avisos.test.js` (novo: cada campo livre tem aviso, aviso visível e ligado ao campo, texto sem
    afirmação legal e sem bloqueio), um teste do validador (texto que parece CPF/e-mail/telefone continua aceito e igual) e a nota do
    Excel. Conferido também na tela, com servidor isolado (Google desligado, dados em pasta temporária).
- **Alerta de CPF, e-mail e telefone (a parte opcional), implementado em 08/12/2026. Testes executados em 16/12/2026 (passaram).**
  - Nos mesmos 9 campos de texto livre, um alerta aparece junto ao campo ("Atenção: este texto parece conter … Confira antes de
    salvar.") e some quando o trecho é apagado. Também aparece ao abrir um registro que já tenha texto assim (só mostra).
  - **Só avisa:** não bloqueia o salvamento, não apaga nem corrige o texto e não repete o que encontrou. A detecção é feita só na
    tela, em memória: nenhum pedido novo ao servidor, nada em log ou armazenamento, e registros salvos não mudam. Servidor,
    validador e Excel não mudaram.
  - **O que reconhece:** e-mail; CPF com dígitos verificadores válidos; telefone **com DDD** (com parênteses, `+55`, hífen, ou
    celular com 11 dígitos).
  - **Limites:** não reconhece nomes, endereços nem dados sensíveis; não alerta para telefone sem DDD, fixo digitado só com algarismos
    ou CPF digitado errado; um número de outra natureza com o mesmo formato (por exemplo, 11 dígitos) pode gerar alerta. Datas, valores
    em reais, códigos IBGE e números de processo estão entre os exemplos dos testes, o que não garante todos os casos.
  - Testes: `tests/unitarios/manual-alerta-dados.test.js` (novo). Em `manual-avisos.test.js`, o teste que exigia **nenhuma**
    detecção no `manual.js` foi trocado: agora exige que a detecção não participe do formulário nem do envio.
  - `manual-alerta-dados.test.js` e `manual-avisos.test.js` passaram em 16/12/2026 (DOM de mentira; não houve suíte inteira).
  - **Pendente:** conferir o alerta na tela, no navegador. O pacote instalado (0.2.0) **não** tem o alerta.

### Fase 2 — Login e perfis (G)
- **O quê:** contas locais (senha com hash `scrypt` do `node:crypto`, sem dependência nova), sessão com cookie seguro, perfis
  **consulta**, **conferência** e **administrador**. **Configurável:** um cliente com uma pessoa só pode deixar desligado.
- **Por quê:** controle de acesso e responsabilização.
- **Pronto quando:** sem login não se lê nem grava conferência nem se baixa exportação (quando ligado); só administrador liga o Google;
  testes de acesso negado.
- **Observação:** com a instalação independente (28/11/2026), as contas e o login são **de cada instalação**; não há acesso pela rede
  nem servidor central no plano atual. Se um dia houver acesso de outro computador, será preciso HTTPS (guia D2).

### Fase 3 — Responsável vindo do login (M) — depende da Fase 2
- **O quê:** a conferência grava o usuário autenticado, não um texto digitado. Registros antigos continuam marcados "autodeclarado".
- **Pronto quando:** não dá para gravar em nome de outra pessoa; o Excel mostra a origem do nome.

### Fase 4 — Retenção configurável (M)
- **O quê:** o cliente define por quanto tempo guarda exportações, arquivos em quarentena e (quando existirem) logs; limpeza só por ação
  do administrador ou em rotina configurada, sempre com registro do que foi apagado. **Nunca apaga conferências sozinho.**
- **Por quê:** a LGPD pede guardar só pelo tempo necessário. Hoje as exportações nunca são apagadas.
- **Situação:** **não implementada.** As decisões de retenção foram **aprovadas pelo usuário em 28/11/2026** para orientar a
  implementação (abaixo). **Foram implementados só:** o aviso da decisão 4 (mensagem clara quando o limite de 1.000 revisões bloqueia
  uma nova revisão), a decisão 5 (o navegador não lembra mais o último responsável) e o **aviso** da decisão 1 (lista e avisa as
  exportações com mais de 90 dias, sem apagar), em 30/11/2026; e o **aviso** da decisão 2 (lista e avisa os arquivos em quarentena com
  mais de 90 dias, sem apagar), em 01/12/2026. As demais decisões continuam **não implementadas**: nenhuma exclusão (nem de exportações
  nem da quarentena) e nenhuma regra nova de cópias (aguardam a revisão jurídica).

#### Retenção dos dados locais — DECISÕES APROVADAS PELO USUÁRIO (28/11/2026)

> Aprovadas para **orientar a implementação**; **nada foi implementado**. Os 90 dias e a cópia diária por 30 dias foram sugeridos pelo
> Claude e **aprovados pelo usuário**; continuam **sem valor de orientação jurídica** (ver decisão 8). Onde estas decisões diferem do
> texto original da Fase 4 (acima) ou do rascunho (abaixo), **valem estas decisões**.

1. **Exportações (`exportacoes/*.xlsx`):** depois de **90 dias**, o aplicativo **lista e avisa** quais estão antigas. A exclusão é
   **só manual**, por ação da pessoa e **com confirmação**. **Nunca apagar automaticamente** (não haverá rotina de limpeza).
   - **Aviso IMPLEMENTADO em 30/11/2026** (só o aviso; **a exclusão manual NÃO foi implementada** e aguarda a revisão jurídica).
     `listarExportacoes()` em `src/app/exportacoes.js` lê **só metadados** (nome e data do arquivo, com `readdir` e `stat`; o conteúdo
     dos arquivos Excel **nunca é aberto**) e marca como antiga a exportação com **mais de 90 dias**; **exatamente 90 dias ainda está
     no prazo**. A data usada é a de modificação do arquivo, que é a da criação, porque o aplicativo nunca reescreve uma exportação.
     Considera só arquivos com nome de exportação (o mesmo padrão do download); pastas e outros arquivos ficam de fora.
   - Rota **só de leitura** `GET /api/exportacoes` (nome, data, idade em dias e marcação). **Não há rota nem botão para apagar.**
   - Tela (painel do lote): ao abrir a página e depois de cada exportação, mostra "N exportação(ões) do Excel com mais de 90 dias
     nesta pasta", a lista (nome, data e idade; até 20) e o aviso de que os arquivos ficam no computador, podem ter informação
     comercial e nomes, que o aplicativo não apaga nada sozinho e ainda não oferece exclusão, e que cópias baixadas, enviadas por e-mail
     ou guardadas em outro lugar não aparecem na lista. Sem antigas, só uma linha discreta com o total.
   - Testes: `tests/unitarios/exportacoes-antigas.test.js` (pasta temporária: arquivo recente, **exatamente 90 dias**, 90 dias e 1
     segundo e 200 dias; só metadados; ignora outros arquivos e pastas; pasta inexistente; listar não altera nada; o código não abre o
     conteúdo nem tem caminho para apagar; a tela só faz GET e não tem botão).
   - **Lista de exportações anteriores com "Baixar" (14/12/2026; `exportacoes-lista-na-tela.test.js` passou em 16/12/2026, tela não conferida):** não muda esta
     decisão (nada é apagado). Cada download **cria outra cópia**, possivelmente fora da pasta que o aviso de 90 dias acompanha; a
     própria área diz isso. A revisão jurídica deve considerar essas cópias. Detalhes em `docs/app-web-etapa-04.md`.
2. **Quarentena** (`dados/transferegov-manual.corrompido-*.json` e a do contador): **avisar depois de 90 dias**; **manter até a
   revisão**; exclusão **só por ação explícita e confirmada**. **Nunca apagar automaticamente por prazo.**
   - **Aviso IMPLEMENTADO em 01/12/2026** (só o aviso; **a exclusão NÃO foi implementada** e aguarda a revisão jurídica).
     Onde fica a quarentena: na **raiz da pasta de dados** (`dados/` ou `DADOS_DIR`), com nomes fixos que trazem a **data da
     quarentena**: `transferegov-manual.corrompido-AAAAMMDD-HHMMSS-mmm.json` (conferências; UTC) e
     `rotas-google-contador.corrompido-<milissegundos>.json` (contador do Google).
   - `listarQuarentena()` em `src/app/quarentena.js` usa **só `readdir`**: não abre, não lê, não faz `stat`, não move, não restaura,
     não altera e não apaga nenhum arquivo. A data é a **do nome** (a da quarentena), porque renomear preserva a data de modificação
     antiga do arquivo. Marca como antigo o arquivo com **mais de 90 dias**; **exatamente 90 dias ainda está no prazo**. Nomes fora
     desses padrões, datas impossíveis, pastas e o conteúdo de `dados/copias/` ficam de fora.
   - Rota **só de leitura** `GET /api/quarentena` (nome, origem, data da quarentena, idade em dias e marcação). **Não há rota nem
     botão para apagar, mover ou restaurar.**
   - Tela (painel da conferência manual, ao abrir): "N arquivo(s) em quarentena com mais de 90 dias na pasta dados/", a lista (nome,
     origem e data; até 20) e o aviso de que são arquivos inválidos separados para análise, que podem conter os mesmos dados das
     conferências, e que o aplicativo não os abre, não os restaura, não os apaga e ainda não oferece exclusão. Sem antigos, só uma
     linha discreta com o total. **Desde 14/12/2026** o nome de cada arquivo só aparece na visualização detalhada; na simplificada a
     linha traz origem, data e idade (`quarentena.test.js` passou em 16/12/2026; tela não conferida).
   - Testes: `tests/unitarios/quarentena.test.js` (arquivos fictícios em pasta temporária: 1 dia, **exatamente 90 dias**, 90 dias e 1
     segundo, 200 dias e do contador com 90 e 91 dias; só metadados; a data vem do nome; nomes inválidos ignorados; listar não altera
     nada; pasta inexistente; quarentena criada de verdade pelo aplicativo é reconhecida; o código não abre nem apaga; a tela só faz
     GET e não tem botão).
3. **Cópias locais de recuperação das conferências (`dados/copias/`):** manter as **50 mais recentes** e, **além disso, pelo menos uma
   cópia por dia dos últimos 30 dias**. Isso pode chegar a **cerca de 80 arquivos** (50 + até 30 diárias que não estejam entre as 50) e
   **ocupa espaço local**: cada cópia é o arquivo inteiro, então com o arquivo perto de 5 MB seriam cerca de 400 MB. (As 20 cópias do
   contador do Google não mudam.)
4. **Histórico de revisões:** **não apagar nem compactar automaticamente.** Ao chegar a **1.000 revisões** num município, **bloquear
   novas revisões** até uma decisão posterior sobre **arquivamento ou aumento do limite**. (O código já recusava a 1.001ª revisão com
   erro 422; o que falta é decidir o que fazer depois.)
   - **Aviso IMPLEMENTADO em 30/11/2026** (só o aviso; o bloqueio continua igual). Quando uma nova revisão é bloqueada, o servidor
     responde 422 com o código `LIMITE_DE_REVISOES` e a mensagem: "Este município chegou ao limite de 1.000 revisões e a nova revisão
     NÃO foi salva. O histórico foi preservado: nenhuma revisão foi apagada, arquivada ou alterada. Antes de continuar, é preciso decidir
     como proceder (por exemplo, arquivar o histórico ou aumentar o limite). Avise quem mantém o aplicativo." A tela mostra "Limite de
     revisões atingido: a nova revisão não foi salva.", essa mensagem e "Nada foi salvo, e o que você digitou continua nesta tela."
     Vale para registrar e para retirar a conferência; os outros municípios continuam gravando normalmente.
   - Código: `ErroDeLimiteDeRevisoes` em `src/app/manual-armazenamento.js` (bloqueia **antes** de gravar: arquivo, cópias e histórico
     ficam como estavam), repasse do código em `src/app/manual-servico.js` e aviso próprio em `src/app/public/manual.js`.
   - Testes: `tests/unitarios/manual-armazenamento.test.js` (bloqueio, mensagem, arquivo idêntico, histórico com as mesmas 1.000
     revisões, nenhuma cópia nova, segunda tentativa também bloqueada) e `tests/unitarios/manual-servico.test.js` (422 com código e
     mensagem, para registrar e retirar; tratamento próprio na tela).
   - **Não implementado:** arquivamento, compactação, aumento do limite ou qualquer exclusão.
5. **Nome do responsável no navegador:** **deixar de lembrar automaticamente** o último nome digitado, para ele não ficar salvo no
   navegador de um computador compartilhado. (Até 30/11/2026, `src/app/public/manual.js` guardava o nome em `localStorage`.)
   - **IMPLEMENTADO em 30/11/2026.** `src/app/public/manual.js` **não grava nem lê** mais o nome no navegador. Ao abrir o aplicativo, a
     primeira coisa que `manualIniciar` faz é **remover a chave antiga** `manualUltimoResponsavel.v1` (se o navegador tiver bloqueado o
     armazenamento, nada quebra). Os campos "Responsável pela conferência" e "Quem está retirando?" começam vazios; o de responsável só
     vem preenchido com o nome **da própria conferência**, que vem do servidor local, como antes.
   - A pessoa continua digitando o nome e ele é **salvo como parte da conferência**, como antes. **Nomes já registrados** em
     conferências, histórico, cópias e exportações **não foram alterados**. A seleção de municípios no navegador não mudou
     (naquela data; **desde 03/12/2026 ela fica num arquivo local**, ver a Fase 8).
   - Testes: `tests/unitarios/manual-responsavel-navegador.test.js` (nenhuma gravação ou leitura no navegador; o único uso é remover a
     chave antiga; a remoção é a primeira coisa ao abrir; os campos começam sem nome lembrado; a função de limpeza, executada com um
     armazenamento simulado, apaga só a chave antiga e não quebra sem armazenamento).
6. **Registro de exclusões:** **não criar nesta fase.** Sem login, o aplicativo **não consegue comprovar quem excluiu**; o ponto fica
   **fora do escopo atual**. (Isto substitui o "sempre com registro do que foi apagado" do texto original da Fase 4.)
7. **Backup externo:** **não será configurado.** **Perda, roubo ou falha do computador pode causar perda irreversível** dos dados
   daquela instalação, e **as cópias locais não protegem contra isso** (ficam no mesmo disco).
8. **Revisão jurídica:** **antes de implementar exclusões ou retenção automatizada**, a política deve ser revisada pelo **advogado ou
   encarregado de dados**.

**O que ainda falta (nada disto foi feito):**
- A revisão jurídica da decisão 8, antes de qualquer exclusão.
- Implementar, cada item em etapa autorizada: a exclusão manual confirmada das exportações; a exclusão confirmada da quarentena; a
  regra de cópias diárias. *(Já feitos: o aviso de quarentena antiga em 01/12/2026, ver decisão 2; em 30/11/2026, o aviso de exportações antigas, ver decisão 1; parar de lembrar o
  nome no navegador, ver decisão 5; a mensagem de bloqueio ao atingir 1.000 revisões, ver decisão 4.)*
- Decidir depois: arquivamento ou aumento do limite quando um município chegar a 1.000 revisões.
- ~~Rever os textos que ainda recomendam cópia externa~~ — **feito em 30/11/2026** (ver "Divergência a resolver", abaixo).

#### Retenção dos dados locais — análise que embasou as decisões (rascunho de 28/11/2026)

> **Registro histórico.** Esta análise foi feita só pela leitura do código e dos documentos (os dados reais de `dados/` e
> `exportacoes/` **não** foram lidos), **antes** das decisões acima. Por isso as sugestões aparecem nela como "não aprovadas";
> **prevalecem as decisões aprovadas acima**. Nada desta análise é orientação jurídica.

**Premissas (decisões do usuário):** cada computador é uma instalação independente; não há login; **não haverá backup externo**.

**Decisão atual de não usar backup externo e sua consequência:** sem cópia fora do computador, **falha de disco, roubo, formatação ou
perda do computador podem causar perda irreversível** das conferências, do histórico e das exportações daquela instalação. As cópias
locais de recuperação ficam **no mesmo disco**: protegem contra corrupção acidental, **não** contra a perda do computador. Além disso,
o aplicativo apaga arquivos com `fs.rm`, que **não passa pela Lixeira do Windows**: toda exclusão é definitiva.

**Divergência a resolver — RESOLVIDA em 30/11/2026:** os textos abaixo recomendavam guardar cópia em outro local. Foram reescritos
(só texto, nada implementado) para dizer que **não há backup externo**, que os dados e as cópias de recuperação ficam **neste
computador** e que **falha, roubo ou perda do equipamento pode causar a perda dos dados** daquela instalação, sem dar a entender que
as cópias locais protegem contra isso. Lista dos textos revistos (com a frase antiga):
- a tela da conferência manual (`src/app/public/index.html`, aviso `manual-aviso-geral`: "Guarde uma cópia separada dessa pasta em
  local seguro da empresa") e o aviso de arquivo grande (`src/app/public/manual.js`: "Considere guardar uma cópia");
- o comentário de `src/app/manual-armazenamento.js` ("deve guardar uma copia separada em local seguro da empresa");
- `CLAUDE.md` (etapa 5: "o usuário deve guardar uma cópia separada em local seguro da empresa"), `README.md` (etapa 5),
  `docs/app-web-etapa-05.md` ("Você precisa guardar uma cópia separada da pasta `dados/`");
- `docs/app-web-etapa-06.md` e a seção 1.1 deste documento ("A cópia externa fica a cargo de cada empresa"; "não substituem a cópia
  externa (guia D2)"); o documento D2 da seção 3 ("backup de `dados/`");
- `docs/lgpd-rascunho-inventario-de-dados.md` (seções 3, 4 e 7: "cópia externa de `dados/` e `exportacoes/` com restauração testada").

**Comportamento atual, por categoria (conferido no código):**

| Categoria | Onde fica | O que o código faz hoje | Dado pessoal? |
|---|---|---|---|
| Conferências manuais (situação vigente) | `dados/transferegov-manual.json` | Nunca apaga. "Retirar" volta a "não conferido" e mantém o histórico. Aviso na tela se o arquivo passar de 5 MB. | Sim (responsável e textos livres) |
| Histórico de revisões | mesmo arquivo | Só cresce. Com **1.000 revisões** num município, novas gravações são **recusadas** (422); nada é podado. O hash impede editar o histórico por fora. | Sim |
| Cópias de recuperação das conferências | `dados/copias/` | Cópia **inteira** após cada gravação; ficam as **50 mais recentes** (limite por **quantidade**, não por tempo). | Sim |
| Quarentena das conferências | `dados/transferegov-manual.corrompido-*.json` | Criada quando o arquivo principal está inválido. **Nunca é limpa.** | Sim |
| Exportações Excel | `exportacoes/*.xlsx` | **Nunca apagadas** nem sobrescritas. Nome só com data e id do lote; o conteúdo traz responsável e observações. | Sim |
| Contador do Google e cópias | `dados/rotas-google-contador.json`, `dados/rotas-google-contador-copias/` | Só números; 20 cópias; histórico mensal cresce 1 linha por mês; quarentena (`*.corrompido-*`) nunca limpa. | Não |
| Cache de fontes públicas | `cache/municipios.json` (7 dias), `cache/localidades-ibge-2022.json` (30 dias) | Sobrescrito ao renovar. | Não |
| Navegador | `localStorage` | Nada novo é gravado (nome: desde 30/11/2026; seleção: desde 03/12/2026). Só resta a leitura única da seleção antiga, removida após a migração. | Não |
| Seleção de municípios | `preferencias/selecao-municipios.json` e cópias `selecao-municipios.corrompido-*` | Só versão do formato e municípios. Sobrescrito a cada mudança; a quarentena nunca é apagada (e não entra no aviso de 90 dias). | Não (pode revelar interesse comercial) |
| Memória e logs | RAM e console | Lotes somem ao reiniciar; não há arquivo de log. | Não |
| Temporários e trava | `dados/.tmp-*`, arquivo de trava | Apagados automaticamente (temporários após 60 s; trava ao fim da gravação). | Não |

**Opções por categoria (para decisão; nada implementado):**

1. **Conferências manuais:** manter enquanto o município for de interesse; nada é apagado sozinho. Remoção de nomes, se um dia for
   necessária, pela Fase 6 (anonimização), não por exclusão automática.
2. **Histórico de revisões:** manter (é a trilha de quem conferiu o quê, e o hash depende dela). A decidir: por quanto tempo a trilha é
   útil e o que fazer ao chegar a 1.000 revisões (aceitar o bloqueio, como hoje; ou arquivar/compactar as revisões antigas, o que
   exige um mecanismo novo).
3. **Exportações:** prazo configurável com **limpeza só por ação da pessoa** (listar as antigas, confirmar, registrar nome e data do
   que foi apagado, nunca o conteúdo). *Sugestão do Claude, não aprovada: 90 dias.* Limite: o aplicativo só controla `exportacoes/`;
   cópias baixadas, enviadas por e-mail ou abertas no Excel ficam fora do alcance dele (exige orientação à equipe).
4. **Cópias de recuperação:** manter as 50 por quantidade; opcionalmente acrescentar um piso por tempo. *Sugestão do Claude, não
   aprovada: guardar também 1 cópia por dia dos últimos 30 dias.* Sem backup externo, essas cópias são a única forma de recuperação
   (e não cobrem a perda do disco). Custo: cada cópia é o arquivo inteiro (perto de 5 MB, 80 cópias ≈ 400 MB).
5. **Quarentena (conferências e contador):** manter até alguém analisar; apagar só por ação da pessoa, com registro. *Sugestão do
   Claude, não aprovada: aviso na tela depois de 90 dias, sem apagar sozinho* (a quarentena pode ser a única cópia de algo perdido).
6. **Contador do Google:** manter indefinidamente (só números, necessário para o limite mensal, cresce 1 linha por mês).
7. **Navegador:** decidir se o nome do último responsável continua sendo lembrado (em computador compartilhado ele fica até limpar o
   navegador); opções: botão "esquecer meu nome" ou não lembrar.
8. **Registro das exclusões** (se a Fase 4 for implementada): arquivo local só com data, tipo, nome do arquivo e quantidade, nunca o
   conteúdo. Sem login, ele **não identifica com segurança quem apagou** (no máximo um nome autodeclarado).

**Decisões pendentes na época do rascunho** *(os itens 1 a 7 foram respondidos em 28/11/2026 nas decisões aprovadas acima; o item 8
foi resolvido em 30/11/2026, com a revisão dos textos)*:
1. Prazo das exportações e se a limpeza é manual ou por rotina configurada.
2. Prazo do aviso de quarentena e se pode haver exclusão.
3. Cópias: só as 50 por quantidade, ou também um piso por tempo.
4. Histórico: tempo de utilidade e o que fazer ao chegar a 1.000 revisões.
5. Navegador: lembrar ou não o nome do responsável.
6. Registro de exclusões: existir ou não, por quanto tempo, aceitando que não identifica a pessoa.
7. Validação dos prazos com o advogado/encarregado de dados.
8. Resolver a divergência entre a decisão de não usar backup externo e os textos listados acima (tela, código e documentos).

### Fase 5 — Localizar e exportar os dados de uma pessoa (M) — **VERSÃO INICIAL IMPLEMENTADA em 15/12/2026; 4 arquivos de teste da etapa executados em 16/12/2026, suíte inteira não**
- **O quê (plano original):** o administrador busca um nome e recebe onde ele aparece (conferências e revisões) e um arquivo com esses registros.
- **Por quê:** o cliente precisa atender pedidos de titulares (acesso e correção).
- **Versão inicial (decisões do usuário em 15/12/2026), só leitura:** ferramenta **local de linha de comando**, sem rota HTTP e sem tela
  (o servidor e a página não a conhecem). **Não há login**: ela **não comprova a identidade de quem pede a busca nem de quem a executa**, e
  ninguém é registrado como operador.
  - **Como rodar.** No projeto: `npm.cmd run dados-pessoais:buscar` (`exemplos/buscar-dados-pessoais.js`). No pacote e na pasta instalada:
    **`buscar-dados-pessoais.cmd`** (dois cliques ou pelo console), que roda `desktop/portatil/buscar-dados-pessoais.js` com o **Node do
    próprio pacote** (`runtime\node.exe`): **não precisa de `npm`** nem de Node na máquina do cliente. As pastas são as do aplicativo
    empacotado (raiz `APP_DADOS` ou `%LOCALAPPDATA%\ConsultaPrefeituras`; `DADOS_DIR`/`EXPORT_DIR` do ambiente não valem no pacote, como no
    servidor). O `.cmd` pausa no fim. O `gerar-pacote.js` e a verificação do pacote (`conferir-pacote.js`) passaram a incluir os dois arquivos
    novos; o manifesto os lista e, portanto, o `instalar.cmd` os copia. Ambos estão no candidato 0.3.0 (16/12/2026), ainda não instalado.
  - **O termo.** Pedido **no terminal** (interativo), **nunca como argumento**: qualquer argumento recusa a execução (código 2) sem ler nem
    gravar nada, para o termo não ficar no histórico do terminal nem na lista de processos. Texto de **2 a 80 caracteres** (depois de aparar e
    juntar espaços repetidos), sem caracteres de controle. O termo **não é repetido na saída** e **não é gravado em lugar nenhum**
    (revisado em 15/12/2026, a pedido do usuário, para não criar mais uma cópia de dado pessoal): **nem no relatório** (sem campo próprio, nem
    como digitado nem normalizado), **nem no nome do arquivo, nem em log, nem em histórico de buscas** (não existe nenhum; o aplicativo, o
    servidor e o navegador, inclusive o `localStorage`, não conhecem a busca). Ele só existe na memória do processo durante a execução. **Ressalva:**
    o valor de um campo que casou pode, naturalmente, conter o texto pesquisado, e o terminal onde a pessoa digita pode guardar o que foi
    digitado (histórico do terminal ou tela), o que o aplicativo não controla.
  - **A busca.** O termo é procurado como **trecho de texto**, **sem diferenciar maiúsculas, acentos nem espaços repetidos**; pontuação não é
    tratada (CPF com pontos não casa com o mesmo CPF sem pontos). Pesquisa **todas as revisões** do **arquivo atual** de conferências
    (`transferegov-manual.json`), depois de conferi-lo pela mesma verificação do aplicativo (formato e hash). Duas categorias, separadas:
    **`responsavel`** (nome do responsável de cada revisão) e **`textoLivre`** (motivo da alteração, fonte consultada, endereço, motivo de não
    ter confirmado, observações, tipo e descrição de cada ocorrência). Se o arquivo estiver ausente, ilegível ou inválido, **a busca não é
    feita e nenhum relatório é gravado** (e nada é movido, restaurado ou colocado em quarentena).
  - **O que sai de cada achado:** só o **campo que casou** (valor exatamente como foi gravado) e a **identificação mínima da revisão**
    (`codigoIbge`, `versao`, `registradoEm`, `acao`, `campo`). **A revisão inteira não é exportada.**
  - **NÃO pesquisados.** O **conteúdo** das **cópias de recuperação** (`dados/copias`), da **quarentena** (`transferegov-manual.corrompido-*`),
    das **planilhas Excel** e dos **relatórios de buscas anteriores** **não é aberto nem lido**: o relatório lista **só nomes e datas** (por
    `readdir` e `stat`; a quarentena, a data lida do nome), cada grupo marcado `pesquisado: false` / "NÃO PESQUISADO". **Um resultado vazio
    não prova ausência de dados** (o relatório e o terminal dizem isso). A quarentena do contador do Google não entra (não tem dado pessoal).
  - **O relatório.** **Somente JSON**, gravado em **`exportacoes/`** com nome único `busca-dados-pessoais_AAAA-MM-DD_HHMMSS[_n].json`
    (modo exclusivo; **nunca sobrescreve**; o nome **não leva o termo**). O **caminho completo** é mostrado no terminal. Traz: a data
    de geração, a versão do aplicativo, a regra da busca (texto fixo, **sem o termo**), a fonte pesquisada (nome do arquivo, bytes, SHA-256,
    número de municípios e de revisões), a contagem e os achados por categoria, o que não foi pesquisado e os **avisos fixos**: não comprova
    identidade; falsos positivos e negativos; resultado vazio não prova ausência; não pesquisa cópias, quarentena nem planilhas; **não cobre
    cópias externas** (baixadas, por e-mail, backups do Windows); **não é resposta a pedido de titular nem parecer ou declaração de
    conformidade jurídica**; pode conter dados pessoais (os campos que casaram; acesso restrito); e que, se o conteúdo for importado numa planilha, texto que comece com `= + - @` pode virar fórmula. **JSON não executa
    fórmulas**: os valores vão como texto, sem alteração (por isso não há apóstrofo, ao contrário do Excel).
    **Sem achados**, a seção `resultado` traz só `totalDeAchados: 0`, a contagem por categoria e a mensagem "Nenhum resultado foi
    encontrado." (sem listas); a data, a fonte pesquisada, o que não foi pesquisado e os avisos continuam.
  - **Aviso de exportações antigas ampliado.** `GET /api/exportacoes` (`listarExportacoes`) passou a devolver `tipo` (`planilha` ou
    `relatorio-de-busca`); os relatórios são identificados **só pelo nome e pela data** (sem abrir o conteúdo), entram no total e nos "mais de
    90 dias", e o aviso da tela os distingue (o tipo aparece nos dois modos; o nome do arquivo, só no detalhado). Eles **não entram** na lista
    "Exportações anteriores" e **não há download nem rota nova** para eles. **Sem exclusão automática** (nem manual): como antes, a exclusão
    aguarda a revisão jurídica.
  - **Códigos de saída:** 0 concluída; 1 cancelada (nada digitado); 2 uso ou termo inválido; 3 conferências não pesquisáveis; 4 falha ao gravar.
  - **O que a ferramenta NÃO faz:** não altera, move, apaga, restaura nem anonimiza nenhum registro (isso é a Fase 6); não usa rede, `.env`
    nem outros programas; não registra quem a executou; não verifica quem é a pessoa; não corrige dados; não gera a resposta ao titular. O
    **único** arquivo criado é o relatório (se a gravação falhar depois de criá-lo, só esse arquivo parcial é removido).
  - **Limites e pontos a decidir depois:** o relatório **ainda é uma nova cópia de dados pessoais** (os campos que casaram; o termo digitado não é gravado) no mesmo disco,
    sem backup externo e sem exclusão automática; incluir o conteúdo das cópias, da quarentena e das planilhas (hoje só listados); busca por
    CPF, e-mail ou telefone digitados com outra formatação; tela e administrador (dependem da Fase 2); validação jurídica de prazos e
    responsáveis.
  - **Testes (escritos em 15/12/2026; executados em 16/12/2026, sem rede):** `tests/unitarios/busca-dados-pessoais.test.js` (novo; dados fictícios em pastas
    temporárias; inclui processos Node só dos scripts de entrada, sem rede e sem `.env`; **verificam que o termo não é gravado**: sem campo
    próprio no relatório, ausente de todos os arquivos e nomes criados, sem histórico de buscas, e `montarRelatorio` nem o recebe), `exportacoes-relatorios-na-tela.test.js` (novo),
    novos testes em `exportacoes-antigas.test.js` (e o de chaves atualizado para incluir `tipo`) e em `pacote-portatil.test.js` (a lista dos
    arquivos do pacote atualizada e um teste novo do comando). **Resultados:** busca 33 de 33, `exportacoes-antigas` 10 de 10 e
    `pacote-portatil` 14 de 14 numa execução única (57 de 57; pacotes falsos em pasta temporária); `exportacoes-relatorios-na-tela` 7 de 7
    em outra execução (DOM de mentira). A suíte inteira passou depois (16/12/2026, candidato 0.3.0). **Não executados:** o `.cmd` num pacote
    real, o console real e a tela no navegador.

### Fase 6 — Anonimizar um nome sem quebrar o histórico (G) — depende da Fase 5
- **O quê:** trocar o nome de uma pessoa (ex.: quem saiu da empresa) por um código, em todas as revisões, mantendo o histórico válido:
  recalcular a verificação, gravar o evento de anonimização (quem, quando, motivo) e manter as cópias de recuperação coerentes.
- **Por quê:** hoje o histórico só cresce e é verificado por hash; apagar ou trocar um nome **não é possível** sem esse mecanismo.
- **Atenção:** precisa da opinião do advogado sobre **quando** anonimizar (pode haver interesse em manter quem conferiu o quê).

### Fase 7 — Nenhuma telemetria: formalizar (P) — **IMPLEMENTADA em 28/11/2026**
- **Hoje:** o aplicativo só fala com fontes públicas (IBGE, Tesouro/Siconfi/CKAN) e, quando ligado, com o Google. Não envia nada
  para nós.
- **O quê:** um teste automático que falha se o código passar a chamar outro endereço, e uma frase no D1/D5. Vira argumento de venda.
- **Como ficou:** `tests/unitarios/sem-telemetria.test.js` (8 testes em 28/11/2026; 12 em 01/12/2026; 14 desde 02/12/2026; isolados, **sem nenhuma
  chamada real**).
  - **Destinos previstos** (só o servidor local os chama, sempre por https):

    | Destino | Para quê |
    |---|---|
    | `servicodados.ibge.gov.br` | IBGE: Localidades, SIDRA (população) e Pesquisas (indicador A) |
    | `apidatalake.tesouro.gov.br` | Tesouro: API do Siconfi (RGF) |
    | `www.tesourotransparente.gov.br` | Tesouro Transparente (CKAN): metadados e arquivos de CAPAG e CAUC |
    | `routes.googleapis.com` | Google Routes, só sob demanda e só com o recurso ligado |
    | `discricionarias.transferegov.sistema.gov.br` | Transferegov: Registro de Irregularidade (acesso livre), só no clique (desde 18/12/2026) |
    | `idp.transferegov.sistema.gov.br` | Transferegov: provedor de identidade do mesmo acesso livre |

  - **Código do aplicativo × processo do navegador.** Tudo nesta fase (a tabela de destinos e o teste) trata do **código do aplicativo**: o
    servidor local e o código da página. **Não cobre o comportamento do processo do navegador**, que o teste não observa. No protótipo de
    janela dedicada foram observadas conexões atribuídas ao processo do Microsoft Edge (ver Fase 8, etapa 2). **Decisão do usuário
    (02/12/2026): aceitar que o processo do Edge faça conexões externas** (o aplicativo instalável deve usar uma janela do Edge; ver Fase 8).
    Portanto **não se afirma que usar o aplicativo não gera tráfego de rede além dos destinos acima**: o que se afirma é só sobre o código do
    aplicativo.
  - **A página do aplicativo** (o código que roda no navegador) só fala com o próprio servidor (`127.0.0.1`): sem URL absoluta nos scripts, `fetch` só para `/api/...`,
    CSP com `connect-src 'self'` e sem domínio externo, nenhum script, imagem, fonte, CSS, beacon, socket ou rastreador de fora.
    Os únicos endereços externos da página são **dois links clicáveis** exigidos pela atribuição do Google (termos e privacidade).
  - **Código do servidor:** todo endereço externo escrito no código tem de estar na lista; só `fetch` faz chamadas de saída (sem
    `node:https`, `net`, `tls`, `dgram`, `http2`, `child_process` nem `http.request`); `node:http` só no servidor local.
  - **Dependências:** só `read-excel-file` e `write-excel-file`, sem scripts de instalação que acessem a rede.
  - **Em execução:** um "guarda" troca o `fetch` por respostas simuladas para os destinos previstos e **recusa** qualquer outro.
    A consulta de um município (IBGE, Siconfi, CAPAG, CAUC e localidades) tentou só os quatro destinos públicos (e não o Google);
    a rota tentou só o Google, uma vez, com chave falsa. O guarda recusa telemetria, domínio parecido
    (`servicodados.ibge.gov.br.exemplo.com`), `http` sem "s" e os links de navegação.
  - ~~**Limite conhecido:** os arquivos de CAPAG e CAUC eram baixados pela URL que o próprio CKAN do Tesouro informa nos metadados,
    sem restrição.~~ **Resolvido em 01/12/2026** (a pedido do usuário): os conectores CAPAG e CAUC só fazem requisições pela
    **origem oficial** (`src/connectors/capag/origem-oficial.js` e `src/connectors/cauc/origem-oficial.js`, um por conector, sem
    importar um ao outro):
    - só `https`, host **exato** `www.tesourotransparente.gov.br` (não "qualquer subdomínio de gov.br"), porta padrão, sem usuário ou
      senha na URL, sem espaços nem caracteres de controle;
    - caminho só da API `/ckan/api/3/action/package_show` ou dos recursos **do próprio dataset**
      (`/ckan/dataset/<id do CAPAG ou do CAUC>/resource/...`);
    - **redirecionamentos não são seguidos sozinhos** (`redirect: 'manual'`): cada destino passa pela mesma validação, no máximo 3
      saltos; destino para localhost, rede privada, outro domínio, outro dataset ou `http` é recusado **sem fazer a requisição** a ele.
      Redirecionamento sem destino, opaco ou em excesso também falha. A consulta fica `indisponivel` com o motivo.
    - Evidência dos destinos legítimos (validação de 06/11/2026): os arquivos reais ficam em
      `https://www.tesourotransparente.gov.br/ckan/dataset/<id>/resource/<id>/download/<arquivo>`, e o download do CAUC foi servido
      com HTTP 200 **direto**, sem redirecionamento.
    - Testes: `tests/unitarios/origem-oficial-ckan.test.js` (URLs válidas e inválidas: domínio parecido, `http`, credenciais,
      localhost, 127.0.0.1, [::1], rede privada, outro dataset, `..`, outra porta; redirecionamentos válidos e para origem não
      permitida; metadados apontando para fora nos dois conectores) e dois testes novos aqui em `sem-telemetria.test.js`.
    - ~~**Não coberto por esta mudança:** os conectores do IBGE, do Siconfi e do Google usam endereços fixos escritos no código, mas o
      `fetch` deles ainda segue redirecionamentos do jeito padrão.~~ IBGE e Siconfi: **resolvido em 01/12/2026** (abaixo).
  - **IBGE, Localidades do Brasil 2022 e Siconfi só da origem oficial (01/12/2026, a pedido do usuário).** Mesma regra dos downloads
    de CAPAG e CAUC, com um `origem-oficial.js` por conector (`src/connectors/ibge/`, `src/connectors/localidades-ibge/` e
    `src/connectors/siconfi/`), sem importar um ao outro. As origens são **as mesmas já escritas no código**; nada foi acrescentado:

    | Conector | Host exato | Caminhos aceitos |
    |---|---|---|
    | IBGE (API de dados) | `servicodados.ibge.gov.br` | `/api/v1/localidades/…` (Localidades), `/api/v3/agregados/6579/…` (SIDRA, população), `/api/v1/pesquisas/21/…` (indicador A) |
    | Localidades do Brasil 2022 | nenhum desde 22/12/2026 (tabela dentro do programa) | — |
    | Siconfi | `apidatalake.tesouro.gov.br` | só o caminho exato `/ords/siconfi/tt/rgf` (parâmetros na query) |

    - só `https`, porta padrão, sem usuário ou senha, sem espaços nem caracteres de controle; **não** vale "qualquer domínio
      gov.br" nem outro subdomínio do IBGE ou do Tesouro;
    - `redirect: 'manual'`: cada destino é validado **antes** da requisição seguinte, no máximo 3 saltos; destino para outro domínio,
      domínio parecido, localhost, rede privada, `http`, outra porta ou outro caminho é recusado **sem requisição a ele**, inclusive
      para outra fonte prevista (por exemplo, do IBGE para o Tesouro). Sem destino, opaco ou em excesso também falha.
    - Efeito: Localidades, população e Siconfi lançam erro com o motivo (como já acontecia com HTTP de erro); o indicador A fica
      `indisponivel` ("recusada por segurança"), sem trocar de ano; o arquivo de localidades usa a cópia antiga do cache, se houver,
      marcada como desatualizada. O `signal` (tempo limite) e o `User-Agent` continuam valendo em cada salto.
    - **Evidência e limite:** os endereços-base são fixos no código e nas documentações oficiais citadas em cada conector, e as
      consultas reais de Tauá partiram deles. **Se houve redirecionamento nessas consultas, ele não ficou registrado** (o `fetch`
      padrão seguia sozinho). Esta mudança **não foi executada contra os serviços reais**. Se algum deles redirecionar de fato para
      fora da regra (outro host, `http` ou outro caminho, como uma barra no fim), a consulta passa a falhar com o motivo; o novo
      destino só entra de propósito, com evidência (por exemplo, o cabeçalho `Location` observado numa execução autorizada de
      `npm.cmd run test:rede`).
    - Testes: `tests/unitarios/origem-oficial-ibge-siconfi.test.js` (26, simulados) e dois testes novos aqui em `sem-telemetria.test.js`
      (nenhum `fetch` direto nesses conectores; em execução, redirecionamento para telemetria, para outra fonte prevista ou para `http`
      não é seguido).
    - ~~**Fora desta etapa:** o **Google Routes** ainda segue redirecionamentos do jeito padrão.~~ **Resolvido em 02/12/2026** (abaixo).
  - **Google Routes: URL exata e nenhum redirecionamento (02/12/2026, a pedido do usuário).** `src/connectors/google-rotas/origem-oficial.js`
    (sem importar outro conector). Uma revisão apontou que seguir redirecionamentos faria várias requisições ao Google para uma consulta
    enquanto o contador local registra uma só; por isso o Google **não segue redirecionamento nenhum**:
    - **só** `https://routes.googleapis.com/directions/v2:computeRoutes`, a URL que o conector já usava: `https`, host e caminho
      **exatos**, porta padrão, sem usuário ou senha, **sem parâmetros de consulta nem fragmento** (a chave nunca pode viajar na URL);
      **não** vale outro caminho da API, outro serviço do Google (`maps.googleapis.com`), `google.com` nem host parecido;
    - **uma única requisição por consulta** (`redirect: 'manual'`, um só `fetch` no código, sem laço): **qualquer 3xx** (300 a 399,
      inclusive 304, 307, 308 e redirecionamento opaco) encerra a consulta com erro de **mensagem fixa**; não há segunda requisição, nem
      para a própria URL oficial, e o cabeçalho `Location` **nunca é lido, mostrado nem registrado**;
    - **a chave** (`X-Goog-Api-Key`, só no cabeçalho): o módulo não a conhece, só repassa os cabeçalhos, e eles saem **apenas na chamada
      inicial** à URL oficial exata; nunca em outro endereço, na URL, em erro, resultado ou log (mensagens mostram só
      `protocolo//host/caminho` ou o número do status, e o resultado usa motivo **fixo**);
    - efeito: `indisponivel`, código `REDIRECIONAMENTO_RECUSADO`, `chamadaFeita: true` (a requisição saiu, então a tentativa conta no
      contador local). **Cada consulta faz no máximo uma requisição ao Google**, em qualquer resposta: o contador local (1 por consulta),
      as cotas e o intervalo de 7,5 s **não mudaram**. Não há registro de que o Google redirecione essa chamada; **nenhuma chamada real
      foi feita** para escrever esta regra;
    - testes: `tests/unitarios/origem-oficial-google-rotas.test.js` (simulados, chave falsa: chamada válida, todos os status de 300 a 399,
      destinos locais e externos, no máximo uma requisição por consulta, proteção da chave e do `Location`) e dois testes aqui em
      `sem-telemetria.test.js` (um único `fetch` no código; em execução, nenhum 3xx é seguido e a chave só chega ao endereço oficial, uma vez).
    - Com isso, **nenhum conector** do aplicativo segue redirecionamentos sem validação: o Google não segue nenhum, e os demais só seguem
      destinos validados.
  - **Para incluir uma fonte nova:** acrescentar o host na lista do teste, de propósito, e nesta tabela.

### Trilha "virar um aplicativo" (além do tópico de LGPD, também aos poucos)

#### Fase 8 — Instalação para o cliente (G)
- **O quê:** instalador ou pacote para Windows, assistente de configuração (chave do Google **do cliente**, contador inicial, recurso
  **desligado por padrão**), atalho para abrir, atualização de versão sem perder `dados/`.
- **Regra:** o instalador **nunca** inclui a chave de teste nem qualquer chave da nossa conta; a chave é a **única chave da empresa
  cliente**, a mesma em todas as instalações dela, digitada na configuração de cada uma. Cada instalação é independente (dados, fila e contador próprios).
- **Depende de:** escolher a ferramenta de empacotamento (pode exigir dependência nova, que precisa de aprovação).
- **Plano em etapas pequenas (análise de 02/12/2026).** Recomendação: janela dedicada do Microsoft Edge (`msedge --app`) com Node embutido,
  dados por usuário em `%LOCALAPPDATA%`, instalação por usuário e **nenhum servidor central**; a chave do Google nunca vai no instalador
  nem no repositório. O lançador fica **fora de `src/`** (o teste de telemetria proíbe `node:child_process` em `src/`). Cada etapa só começa
  com autorização expressa, uma por vez:
  1. **Caminhos locais configuráveis (`APP_DADOS`) — IMPLEMENTADA em 02/12/2026** (detalhes abaixo).
  2. Protótipo do ciclo de vida sem dados reais (lançador, janela do Edge com perfil próprio, supervisor que encerra o servidor, trava de
     instância única) — **CONCLUÍDA como protótipo em 02/12/2026, com uma limitação de rede** (detalhes abaixo).
  3. Servidor real no protótipo (pastas temporárias, Google desligado, fontes simuladas) — **IMPLEMENTADA como ensaio em 02/12/2026**
     (detalhes abaixo).
  4. Pacote portátil (`node.exe` embutido, `node_modules` de produção, teste de pacote sem `.env`, `dados/`, `exportacoes/`, `cache/`,
     backups nem chave) — **CONCLUÍDA em 03/12/2026** (implementada em 02/12/2026; verificação final e o que não foi executado estão no
     fim dos detalhes abaixo).
  5. Instalador por usuário (script no repositório; desinstalar não apaga dados) — **etapa 5a implementada em 07/12/2026, para uso
     interno, NÃO CONCLUÍDA** (`instalar.cmd` no pacote; detalhes abaixo). Não há instalador `.exe`/`.msi`; instalado de verdade só
     neste computador, pelo usuário.
  6. Assistente da primeira execução (chave da empresa digitada pelo cliente, contador inicial, recurso desligado) — **não implementada**.
  7. Endurecimento (token de sessão por execução, encerramento ordenado, log só com mensagens fixas) — **as três partes estão implementadas
     (15 e 16/12/2026); a validação não está completa** (ver cada parte).
     **Log só com mensagens fixas — 15/12/2026; `registros-sem-mensagem-bruta.test.js` passou em 16/12/2026:** os registros do servidor
     (`console.*` em `server.js`, `lote.js` e `municipios.js`) não repetem mais a mensagem bruta de um erro, nem o aviso ou o motivo dos
     dados manuais (que trazem nome de arquivo, código de município ou trecho do conteúdo): usam texto fixo, mais o **código técnico** do erro
     (por exemplo `EACCES`) só quando ele tem o formato de um código (`src/app/registro-seguro.js`). **Só os registros internos mudaram:** as
     respostas da API, os avisos e motivos da tela e o fluxo não mudaram. **Fora desta parte:** os `console.*` de `desktop/` e `exemplos/` (o
     lançador, o pacote e os scripts de linha de comando), e a saída que o próprio Node escreve numa exceção não tratada (o aplicativo não a
     intercepta).
     **Token de sessão por execução — IMPLEMENTADO e revisado em 16/12/2026; só os dois arquivos de teste dele foram executados; suíte
     inteira, janela real e pacote NÃO validados.**
     - **O problema:** escutar só em `127.0.0.1` não fecha o servidor para os outros programas e usuários do mesmo computador. Quem
       descobrisse a porta poderia ler as conferências, baixar exportações ou, com as rotas ligadas, gastar consultas do Google (a checagem
       de `Origin` só barra páginas de outros sites; um pedido sem `Origin` passava).
     - **Como funciona** (`src/app/sessao-local.js`, só `node:crypto`): o iniciador do pacote sorteia um código de entrada (256 bits), o
       entrega ao servidor pela variável `CODIGO_DE_ENTRADA_DO_APP` (apagada do ambiente ao ser lida) e abre o Edge em `/entrar?c=<código>`.
       O primeiro `GET` com o código certo recebe um cookie `HttpOnly`, `SameSite=Strict`, com **outro** valor sorteado pelo servidor, e é
       levado a `/`. O código **vale uma vez e por 120 s** a partir da subida do servidor (relógio monotônico); o cookie vale enquanto o
       processo do servidor durar. Sem o cookie, **todo pedido** (página, scripts, estilo e `/api`) recebe **401** com mensagem fixa, logo
       depois da checagem de `Host` e **antes** de qualquer rota (um endereço que nem pode ser interpretado recebe **400**, também antes das
       rotas). As checagens de `Host`, `Origin` e `Content-Type` continuam.
     - **Onde vale:** só no servidor iniciado pelo iniciador do pacote. **`npm run web`, o protótipo e o ensaio com fontes simuladas não
       mudam** (sem a variável, nada é exigido). Variável presente e fora do formato: o servidor **não inicia**. Um valor herdado do ambiente
       do usuário é retirado.
     - **Onde o código não aparece:** no registro do iniciador (que mostra `servidor.url`, sem ele, e não repassa o erro de abrir o Edge, que
       poderia trazer os argumentos), no relatório do ciclo, na saída do servidor, em arquivo da pasta de dados ou nas respostas. **Aparece**
       na linha de comando do Edge e pode ficar no histórico do perfil temporário (apagado ao fechar); por isso vale uma vez e por pouco tempo.
     - **Revisão de 16/12/2026, três correções:** o código não expirava (agora 120 s); um erro síncrono ao abrir o Edge subia sem tratamento
       até o console, podendo levar os argumentos junto (agora mensagem fixa e código de saída 2); e um endereço malformado chegava, sem
       sessão, ao erro interno, com 500 e uma linha no registro (agora 400, sem registro).
     - **Limites:** **não é login** e não identifica a pessoa (Fase 2). Não protege contra um programa rodando como o **mesmo usuário do
       Windows**, que lê os arquivos de dados direto e poderia usar o código antes do Edge. A sessão não expira por inatividade. Os cookies
       de `127.0.0.1` **não são separados por porta** e `SameSite` trata as portas como o mesmo site: a proteção conta com o perfil
       temporário do Edge ser usado só pelo aplicativo. O que o servidor faz sozinho ao iniciar (aquecer a lista de municípios, conferir o
       arquivo das conferências) não depende de sessão. Se o Edge levar mais de 120 s para abrir, se a resposta da entrada se perder ou se o
       endereço for colado em outro navegador, aparece "não pertence à sessão atual" e é preciso fechar e abrir de novo.
     - **Testes, executados em 16/12/2026 (26 de 26 numa execução única, sem rede externa, sem Edge):**
       `tests/unitarios/sessao-local.test.js` (módulo, expiração com relógio injetado, uso único concorrente, ciclo com Edge falso) e
       `tests/unitarios/sessao-local-integracao.test.js` (o servidor real isolado: pedidos a todas as famílias de rota sem cookie, com cookie
       falso e com o código no lugar do cookie, com a pasta de dados idêntica antes e depois e nenhuma fonte consultada; o fluxo com sessão
       até o download; e o comando do `npm run web` sem sessão). **Não executados:** a suíte inteira e `desktop/portatil/testar-pacote.js`,
       que foi ajustado para entrar pela sessão.
     - **Regressão antes do commit, 16/12/2026 (245 de 245, execução única, sem rede externa, Edge falso):** os 16 arquivos unitários
       existentes que cobrem `server.js`, `ciclo.js` e `lancar.js`, entre eles `pacote-portatil.test.js`. Nenhuma falha, nenhuma correção
       necessária. O `pacote-portatil.test.js` **não executa** o `testar-pacote.js`: o ajuste nesse script continua sem validação.
     - **Depois, em 16/12/2026 (candidato 0.3.0):** a suíte inteira passou (741 de 741) e o `testar-pacote.js` também (37 de 37, Edge falso).
     - **Pendente:** conferir **numa janela real do Edge** a abertura, o F5,
       a consulta, a exportação e o "Baixar" (o comportamento do Edge com o redirecionamento e o cookie não é coberto pelo Edge falso). O
       instalado 0.2.0 não tem esta mudança.
     **Encerramento ordenado do servidor — IMPLEMENTADO em 15/12/2026; `encerramento-ordenado`, `instalador`, `prototipo-desktop`,
     `pacote-portatil` e `app-simulado` executados (102 de 102 na última execução, Edge falso); suíte inteira, pacote real e janela
     real NÃO validados.** Quando a
     janela é fechada e o iniciador fecha o pipe de entrada do servidor (a "corda de vida"), o servidor **não sai mais na hora**:
     (1) **para de aceitar pedidos novos** (`server.close()`; um pedido que chegue numa conexão já aberta recebe **503** com
     `Connection: close`, antes de qualquer leitura ou gravação); (2) **deixa as operações em andamento terminarem, até 10 s**: os pedidos
     HTTP já recebidos (gravação de conferências e da seleção, exportação, consulta de rota) e as consultas em segundo plano (um lote em
     andamento recebe o pedido de **cancelamento**, que impede municípios novos; os já iniciados terminam; o resultado do lote é só de
     memória e se perde de qualquer forma ao sair); (3) fecha as conexões ociosas e sai com um código: **0** = tudo terminou, **3** = o
     prazo acabou e as operações restantes foram interrompidas (as conexões são fechadas à força). Código em `src/app/encerramento.js`
     (módulo novo, sem importações, sem `console.*`, sem processos nem rede) e três linhas em `server.js` (a recusa no começo do
     tratador, o evento do processo e o cancelamento do lote); **os registros com mensagens fixas não foram alterados.**
     - **Quem aciona:** `desktop/portatil/corda-de-vida.js` (pacote) e `desktop/simulacao/isolamento.js` (ensaio). Com o evento
       registrado pelo servidor, o fim do pipe só **pede** o encerramento e há um **limite máximo de 13 s**: se o servidor não terminar,
       o próprio processo sai com o código **4**. Sem o evento (outro servidor, queda antes de subir, `npm run web`), o comportamento é o
       de sempre: sai na hora. Nenhum tratador de sinal novo (Ctrl+C em `npm run web` não mudou).
     - **O iniciador** (`criarFechamentoDoServidor` em `desktop/ciclo.js`, usado pelo pacote; uma cópia em
       `desktop/simulacao/app-simulado.js`, porque aquela pasta só importa arquivos dela) fecha o pipe, **espera até 15 s** o processo sair
       por conta própria e **só então** encerra, por `kill()`, o **processo que ele próprio abriu** (mais 5 s de espera). O relatório do
       ciclo ganhou `encerramentoDoServidor`: `ordenado`, `operacoes-interrompidas`, `limite-maximo`, `saida-inesperada`, `forcado` ou
       `nao-confirmado`, e cada caso fora do normal vira uma linha no registro do iniciador. **Nenhum PowerShell, WMI, `tasklist`,
       `taskkill` nem outro executável**; nenhum outro processo é tocado.
     - **Se o encerramento não puder ser confirmado:** o servidor só vale como encerrado quando o **processo saiu**. Do contrário o
       iniciador registra **"NÃO CONFIRMADO: o servidor do aplicativo não confirmou o encerramento…"**, devolve o código 6 (limpeza) e **não
       apaga a pasta temporária** (como já não apagava com o perfil do Edge em uso). A indicação "NÃO CONFIRMADO" do **fechamento da
       janela** (código 5) continua como era.
       - **A trava de instância única (revisado em 15/12/2026, a pedido do usuário).** A primeira versão soltava a trava na hora, mesmo com
         o servidor sem confirmar a saída: uma **segunda instância** (ou o **instalador**, que usa a mesma trava) poderia abrir enquanto o
         servidor anterior ainda estivesse ativo, gravando nos mesmos dados. **Agora o iniciador MANTÉM a trava e espera a saída do
         servidor (até 60 s; um segundo Ctrl+C/sinal desiste da espera).** Se o servidor sai nesse período, o encerramento passa a
         `saiu-durante-a-espera`, a pasta temporária é apagada e o código é ok. Se não sai, o registro diz que o servidor pode continuar
         ativo e manda fechar o `node.exe` aberto pelo aplicativo antes de abrir ou instalar de novo.
       - **Lacuna depois da espera, e a solução (15/12/2026, a pedido do usuário): a trava do PRÓPRIO SERVIDOR.** A trava acima é um
         *named pipe* **do processo do iniciador**; quando ele termina, o Windows a solta e nenhum código dele a segura depois disso.
         Por isso o **processo do servidor segura uma segunda trava nomeada enquanto viver**: o mesmo nome da trava do aplicativo + o
         sufixo `-servidor` (`desktop/portatil/corda-de-vida.js`, carregado dentro do servidor e fora de `src/`, porque o teste de
         telemetria proíbe `node:net` lá). O Windows solta esse pipe quando o processo do servidor termina, **por qualquer motivo, inclusive
         à força**. Sem serviço do Windows, sem arquivo de trava, sem rede (pipe nomeado local).
         - **Quem confere:** o **iniciador**, logo depois de pegar a própria trava e **antes** de criar pastas, subir servidor ou abrir
           janela (`CODIGOS.servidorAnteriorAtivo` = 7, mensagem "um servidor … de uma execução anterior ainda está ativo"); e o
           **instalador** (`instalacao.js`), antes de copiar ou mover qualquer coisa (código "aplicativo aberto"). Um servidor novo com a
           trava ocupada **não inicia** (código 5, antes de rodar o código do servidor); nome de trava fora do padrão (pipe local terminado
           em `-servidor`) também não (código 6). Na dúvida (trava ocupada, erro ou sem permissão) conta como **ocupada**: não abre.
         - **Como o iniciador entrega o nome:** variável `TRAVA_DO_SERVIDOR`, definida só por ele (o ambiente do usuário não a injeta). Sem a
           variável (por exemplo `npm run web`, ou o servidor de teste) não há trava e nada muda.
         - **Sem corrida:** a conferência do iniciador acontece com a trava dele já presa e ele a solta (a do servidor, que acabou de
           conferir) antes de subir o servidor novo; ninguém mais entra nesse intervalo.
         - **Limites:** só cobre servidores iniciados **com** o iniciador do pacote (que passa o nome); um servidor iniciado à mão não a
           segura. Se um servidor continuar vivo e **travado**, a instalação e a abertura ficam recusadas até ele ser encerrado
           (Gerenciador de Tarefas, o `node.exe` aberto pelo aplicativo): é o comportamento desejado, mas exige ação do usuário. O nome
           da trava é próprio de cada usuário do Windows, como o da trava do aplicativo: não protege entre usuários diferentes.
           O instalado (0.2.0) não tem isso; entra no candidato 0.3.0, de 16/12/2026.
       - Em qualquer caso a trava é solta ao fim, mesmo se algo da limpeza falhar (antes, uma exceção em `fechar()` a deixaria presa até o
         processo acabar). As travas do próprio aplicativo nos dados (arquivo `.lock` das conferências) já são soltas ao fim de cada
         gravação, que faz parte dos pedidos esperados.
     - **Limites:** o servidor de teste do protótipo da etapa 2 (`desktop/servidor-teste.js`, página falsa) segue saindo na hora. Um pedido
       que passe de 10 s é interrompido (consultas lentas às fontes podem passar disso; o resultado do lote já se perde ao sair). O
       prazo e o limite máximo são constantes (não configuráveis). **Não validado** numa sessão real (janela real, antivírus, outro
       computador). O candidato 0.3.0 (16/12/2026) inclui a mudança e passou no teste isolado do pacote, com Edge falso; o instalado
       (0.2.0) não a tem.
     - **Testes (executados em 15/12/2026; última execução, junto de `instalador`, `prototipo-desktop`, `pacote-portatil` e `app-simulado`: 102 de 102):** `tests/unitarios/encerramento-ordenado.test.js` — inclui a trava do próprio servidor (servidor de ensaio que a segura e a solta, inclusive morto à força; segundo servidor não inicia; 2ª instância e instalador recusados **depois** do timeout do iniciador, e liberados quando o antigo sai) —  ciclo normal, requisição em andamento (a
       resposta chega inteira antes da saída), prazo esgotado, tarefas em segundo plano, recusa 503, corda de vida com processo falso,
       fechamento do iniciador com filhos falsos (ordenado, kill, não confirmado), ciclo do iniciador com servidor e Edge falsos
       (**encerramento NÃO CONFIRMADO**, pasta em uso não apagada, trava solta) e um ensaio com um processo Node real que só usa o módulo
       novo (não importa `server.js`). Nenhuma janela, nenhum Edge, nenhuma rede fora de `127.0.0.1`.
  8. Atualização manual com versão visível e assinatura do instalador — **não implementada**.
  - **Decisões ainda pendentes:** instalação por usuário ou por máquina; onde ficam as exportações (em `%LOCALAPPDATA%` não sincronizam com
    nuvem; em Documentos o OneDrive pode sincronizar); atualização automática (uma verificação de versão seria um destino externo novo);
    orçamento para assinatura de código.
  - **Etapa 1 — o que foi feito.** Os caminhos locais passaram a ser resolvidos num só módulo, `src/app/caminhos.js`. Para **cada** caminho:
    (1) a variável explícita, se for um caminho **absoluto** (`DADOS_DIR`, `EXPORT_DIR`, `CACHE_DIR`, `ENV_FILE`); (2) senão `APP_DADOS`, a raiz
    opcional da instalação: `<APP_DADOS>/dados`, `/exportacoes`, `/cache` e `/.env`; (3) senão o padrão de sempre, na pasta do projeto. **Sem
    `APP_DADOS` nada muda.** Valor vazio ou relativo de uma variável explícita continua ignorado, como antes. `APP_DADOS` definida mas relativa é
    **erro de configuração** (mensagem fixa), não um "ignora": cair em silêncio na pasta do projeto poderia gravar os dados da instalação no
    lugar errado. A lista de municípios (`municipios.js`), que era a exceção, agora também usa a pasta de cache configurada; o servidor passa
    essa mesma pasta ao conector de localidades, que continua isolado (não importa o módulo de caminhos). Os módulos de dados, exportações e
    ambiente (`manual-servico.js`, `exportacoes.js`, `env.js`) e o contador inicial das rotas passaram a usar o mesmo módulo; as constantes
    `PASTA_PADRAO_DOS_DADOS` e `PASTA_PADRAO_DAS_EXPORTACOES` continuam existindo (o padrão sem `APP_DADOS`).
    **O que a etapa 1 NÃO faz:** não cria, migra, copia nem apaga pastas (o módulo só calcula caminhos e não importa `node:fs`; quem grava
    cria a pasta na hora, como antes); não instala nada e não criou lançador nem instalador; a `APP_DADOS` vem do **ambiente do processo** (um futuro
    lançador a definirá), **não do `.env`**, que fica dentro dela; nada muda para quem não a define. **Atenção:** uma máquina com `APP_DADOS`
    definida no ambiente faz falhar os testes antigos que comparam com as constantes padrão: rode `npm.cmd test` sem `APP_DADOS`.
    Testes: `tests/unitarios/caminhos.test.js` (12, só pastas temporárias, IBGE simulado, sem rede nem servidor nem Google).
    *(03/12/2026: há um quinto caminho, `preferencias/` — `PREFERENCIAS_DIR` ou `<APP_DADOS>/preferencias` —, também retirado do
    ambiente dos ensaios e bloqueado pelo isolamento, junto com a pasta real `%LOCALAPPDATA%\ConsultaPrefeituras`.)*
  - **Etapa 2 — o protótipo.** `desktop/` (fora de `src/`, sem dependências): `lancador.js` (`node desktop/lancador.js`), `ciclo.js` e
    `servidor-teste.js` (desde a etapa 3, esta página falsa roda com `--servidor-de-teste`). **Não é o aplicativo:** o servidor só devolve uma página falsa em `127.0.0.1`; `src/app/server.js` não é iniciado e
    nenhum `.env`, `dados/` ou `exportacoes/` é lido. Sequência: acha o `msedge.exe` (se não houver, avisa claramente e não cria nada) →
    trava de instância única (um *named pipe* do Windows por usuário: o Windows o solta sozinho se o processo morrer; não há arquivo de
    trava) → pastas temporárias para `APP_DADOS` e para o perfil do Edge, em `desktop/.tmp/` (fora do `%LOCALAPPDATA%`, ignorada pelo Git) →
    servidor de teste numa porta livre → `msedge --app` → acompanha o processo aberto e o perfil → encerra o servidor, apaga as pastas
    e solta a trava. Se o fechamento não puder ser confirmado, o resultado diz **"não confirmado"** (código 5) em vez de presumir. O servidor
    também se encerra sozinho se o lançador morrer. **Na etapa 2 a confirmação consultava os processos pelo PowerShell; desde a etapa 4
    não consulta mais (ver abaixo).**
    - **Validação manual (02/12/2026, uma execução, Edge 158, página falsa):** a janela abriu em modo de aplicativo (a página informou
      `standalone`); o processo aberto era o principal do Edge (sem repasse a outro processo); a segunda instância foi recusada; a janela foi
      fechada por `WM_CLOSE` (o efeito de clicar no X) e o lançador detectou o fim em cerca de 27 s de janela aberta; servidor encerrado,
      temporários apagados, trava solta, nenhum processo sobrando; os processos do Edge do dia a dia não foram tocados.
    - **Rede — código do protótipo:** o servidor de teste escuta só em `127.0.0.1` e o seu código não abre conexões de saída; a página falsa
      não tem endereço externo; o código do protótipo não chama IBGE, Tesouro nem Google. Isso descreve o código, **não tudo o que a execução
      fez na rede**.
    - **LIMITAÇÃO OBSERVADA — processo do Edge:** o protótipo passa ao Edge opções para que não saia do computador (proxy inexistente, nomes
      bloqueados, sem atualização nem sincronização). Mesmo com o proxy na linha de comando, foram observadas **duas conexões TCP atribuídas ao
      processo do Microsoft Edge, para um IP na porta 443**. **O destino, o protocolo, o conteúdo e a causa não foram determinados.** O
      protótipo iniciou o Edge: não se afirma que as conexões eram independentes desse lançamento, nem que dados do aplicativo foram
      enviados, nem que foi comprovado que nenhum dado foi enviado. Também não se afirma que uma execução do protótipo não usa rede. O
      lançador mostra um aviso antes de abrir a janela.
    - **Não verificado:** clique com o mouse no X, Ctrl+C e fechamento do console numa sessão real (só simulados nos testes), repetição do
      ciclo, Edge com políticas corporativas ou modo em segundo plano forçado, e máquinas sem o Edge de verdade.
    - **Decisão do usuário (02/12/2026): aceitar que o processo do Edge faça conexões externas** (ver Fase 7). As opções de bloqueio continuam
      nos argumentos do protótipo, sem serem tratadas como garantia. Políticas de grupo ou firewall exigiriam administrador e mudança de
      configuração de segurança, e não foram tentadas.
    - Testes: `tests/unitarios/prototipo-desktop.test.js` (Edge **falso**, nenhuma janela; o arquivo de uso do perfil é simulado).
  - **Etapa 3 — o servidor real dentro do protótipo, com as fontes SIMULADAS.** `node desktop/lancador.js` agora sobe `src/app/server.js`
    (**sem alterá-lo**, nem nada em `src/`) em pastas temporárias; `--servidor-de-teste` mantém a página falsa da etapa 2. O que o ensaio garante:
    - **ambiente:** `APP_DADOS` temporária e inédita; `ENV_FILE` apontando para um arquivo que não existe; `GOOGLE_ROTAS_ATIVO=nao`; sem
      chave, `DADOS_DIR`, `EXPORT_DIR`, `CACHE_DIR`, `NODE_OPTIONS` ou proxy herdados. Se algo disso falhar, o servidor **não é iniciado**;
    - **fontes simuladas** (`desktop/simulacao/fontes-falsas.js`): IBGE (lista, município, população, indicador A), Siconfi, CAPAG (planilha
      gerada na hora) e CAUC (CSV), só para o município fictício `2399999` e a lista de 5.100 municípios inventados. **Nenhum dado é real.**
      O Google fica desligado; as localidades (rotas) não são simuladas;
    - **bloqueio** (`desktop/simulacao/isolamento.js`, carregado com `node --import` antes do servidor): `fetch` só responde o que está
      simulado e **recusa o resto** (falha fechada); conexões TCP e consultas de nome fora do `127.0.0.1`, UDP e processos filhos são
      recusados; acesso a `dados/`, `exportacoes/`, `cache/`, `backups/` e `.env` reais é recusado; cada recusa é registrada no resultado;
    - **por que é verificável:** todo acesso externo de `src/` passa pelo `fetch` global (o teste de telemetria proíbe `https`, `net`, `tls`,
      `dgram`, `http2` e `child_process` em `src/`), e as camadas de rede cobrem o que fugisse disso;
    - **o que isso NÃO cobre:** o **processo do Edge** pode fazer conexões próprias (decisão registrada na etapa 2); o bloqueio vale para o
      processo do servidor. Não é uma barreira do sistema operacional: um código escrito para contorná-la (por exemplo, um módulo nativo)
      não seria detido. As respostas simuladas **não provam** que os serviços reais continuam respondendo nesse formato.
    - O servidor encerra quando a janela fecha ou se o lançador morrer. O encerramento é abrupto (como fechar o processo): o encerramento
      ordenado é da etapa 7.
    - Testes: `tests/unitarios/app-simulado.test.js` (isolamento, bloqueios, fluxo completo no app real com Edge **falso**: página,
      municípios fictícios, consulta com as quatro fontes, exportação na pasta temporária e limpeza).
    - **Validação manual (02/12/2026, uma execução, dados fictícios):** a janela do Edge abriu o aplicativo real ("Consulta de Prefeituras")
      e o servidor registrou os pedidos da própria janela (página, scripts, estilo e as consultas de abertura: municípios, exportações,
      lote, quarentena, estado das rotas e da conferência). **A consulta e a exportação não foram clicadas dentro da janela do Edge** (o
      controle de tela só permite olhar navegadores): foram feitas no navegador embutido do aplicativo de desktop, contra o **mesmo servidor**
      do ensaio, com a janela do Edge aberta. Município fictício adicionado, consultado (quatro fontes `ok`), detalhes abertos e Excel
      exportado para `<APP_DADOS>/exportacoes` temporária. 11 chamadas simuladas, **nenhuma recusada**, nenhum bloqueio de rede, arquivo ou
      processo; o processo do servidor não tinha conexão fora do `127.0.0.1` no momento da conferência. Janela fechada por `WM_CLOSE`;
      servidor encerrado, temporários (com a exportação) apagados e trava solta. As conexões do processo do Edge não foram medidas desta vez.
    - **Validação pelo usuário dentro da janela do Edge (02/12/2026, duas execuções, dados fictícios).** Os cliques foram do usuário; o
      assistente conferiu o resultado impresso no terminal e, depois, os processos e as pastas.
      - **1ª execução:** busca, seleção de três cidades de preenchimento ("Cidade de Exemplo 101", "1008" e "1011"), consulta, detalhes e
        exportação. Essas cidades **não têm dados simulados**: 8 chamadas simuladas e **8 recusadas** (IBGE e Siconfi), como a falha fechada
        prevê. Não serve como validação da consulta com sucesso. O Edge também pediu o download do `.xlsx`; uma cópia pode ter ficado na
        pasta de downloads do usuário, **fora da pasta temporária e fora da limpeza** (não verificado).
      - **2ª execução:** o usuário informou ter seguido o roteiro (só o "Município Fictício de Teste", conferindo os valores fictícios nos
        detalhes, exportando e fechando no X) e não relatou divergência. O registro do servidor mostra a consulta, os detalhes de
        `2399999` e a exportação, com 11 chamadas simuladas, **nenhuma recusada** e sem pedido de download. **O registro não guarda o que
        apareceu na tela**: os valores exibidos não foram conferidos pelo assistente.
      - **Nas duas:** nenhum bloqueio de rede, arquivo ou processo registrado; janela fechada, código 0, servidor encerrado, temporários
        removidos e trava solta. As conexões do processo do Edge não foram medidas; destino, protocolo e conteúdo seguem não identificados.
      - **A planilha exportada não foi aberta no Excel** neste ensaio.
  - **Etapa 4 — pacote portátil (sem instalador). CONCLUÍDA em 03/12/2026** (ver "Conclusão" abaixo).
    - **Node embutido:** 24.23.0 LTS ("Krypton", 30/11/2026), `node-v24.23.0-win-x64.zip` (37.837.704 bytes) e `SHASUMS256.txt`, baixados
      só de `https://nodejs.org/dist/v24.23.0/`. SHA-256 conferido: `7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772`.
      O `node.exe` extraído tem assinatura válida da OpenJS Foundation. A assinatura PGP do `SHASUMS256.txt` **não** foi conferida.
    - **Gerar:** `node desktop/portatil/gerar-pacote.js` (sem rede e sem npm; o download é feito à parte, para `dist-portatil/downloads/`).
      Confere o checksum **antes** de extrair, monta em staging e grava em `dist-portatil/ConsultaPrefeituras-portatil-0.1.0-win-x64/`
      (ignorada pelo Git; nunca sobrescrita). As dependências de produção são copiadas do `node_modules` local, com a versão igual à do
      `package-lock` (a integridade contra o registro npm **não** é reconferida).
    - **Conteúdo (972 arquivos, 98 MB):** `iniciar.cmd`, `LEIA-ME.txt`, `manifesto.json` (SHA-256 de cada arquivo), `runtime/node.exe`,
      `licencas/`, `app/src/`, `app/desktop/` (ciclo de vida e iniciador) e `app/node_modules/` (8 bibliotecas de produção).
      Verificação de conteúdo: `desktop/portatil/conferir-pacote.js` (lista fechada; recusa `.env`, `dados/`, `exportacoes/`, `cache/`,
      `backups/`, `.git`, planilhas, temporários, chave do Google e arquivo diferente do manifesto).
    - **Licença do `worker-f` 0.1.20** (dependência do `read-excel-file`): o pacote npm declara MIT, mas **não traz o texto da licença**.
      Conferido em 02/12/2026 nos metadados do npm e no repositório oficial (`gitlab.com/catamphetamine/worker-f`): a tag `v0.1.20`
      (commit `32742a0f`) **não tinha `LICENSE`**; o texto MIT está no ramo `main`, criado em 17/11/2026 (commit `5c43fa5c`), depois da
      versão (07/08/2026). **Decisão do usuário, para o pacote de teste:** manter a 0.1.20 e incluir em `licencas/` o texto
      (`worker-f-LICENCA-MIT-do-repositorio.txt`, transcrito da página) e a nota `worker-f-PROVENIENCIA.txt`, guardados em
      `desktop/portatil/licencas/`. Nada é acrescentado dentro de `app/node_modules/worker-f`; `package.json`, `package-lock.json` e a
      biblioteca não mudaram. Outra versão do `worker-f` interrompe a geração. **Isto não é parecer jurídico: confirmar a licença antes de
      qualquer distribuição comercial.**
    - **Em uso:** dados, exportações, cache e `.env` em `%LOCALAPPDATA%\ConsultaPrefeituras` (ou na `APP_DADOS` definida); temporários em
      `<APP_DADOS>\tmp`, apagados ao fechar. Sobras de uma queda em `<APP_DADOS>\tmp` ainda não são limpas.
    - **Seleção de municípios entre aberturas (opção A, 03/12/2026).** O perfil do Edge é temporário e a porta muda a cada abertura,
      então a seleção deixou o `localStorage` e passou a `<APP_DADOS>\preferencias\selecao-municipios.json` (sem `APP_DADOS`:
      `%LOCALAPPDATA%\ConsultaPrefeituras\preferencias\`), fora do pacote e independente de `dados/` e `exportacoes/`. Conteúdo,
      avisos e limitações: `docs/app-web-etapa-02.md` (Revisão 2). Proteções: o verificador recusa pasta `preferencias/` e arquivos
      `selecao-municipios*` no pacote; o iniciador não repassa `PREFERENCIAS_DIR`; os ensaios bloqueiam `preferencias/` do projeto e a
      pasta real `%LOCALAPPDATA%\ConsultaPrefeituras`. O ciclo de fechamento do Edge **não mudou** (só a lista de variáveis retiradas
      do ambiente do servidor, em `desktop/ciclo.js`).
    - **O bloqueio que apareceu:** na primeira versão, o fechamento era confirmado consultando os processos pelo PowerShell, e o Windows
      recusou abri-lo (`spawn EPERM`) a partir de `.js` com o `node.exe` do pacote; o teste ficou em 25 de 26. **Causa não confirmada**
      (há Kaspersky Endpoint Security gerenciado e Microsoft Defender; nenhum evento achado nos registros do Windows consultados; os do
      Kaspersky não foram consultados). **Não foi contornado:** nada de trocar extensão, criar exceção ou mexer no antivírus.
    - **Confirmação do fechamento sem PowerShell** (autorizada pelo usuário; `desktop/ciclo.js`, vale para o protótipo e o pacote). Nenhum
      comando, shell ou outro executável consulta ou encerra processos (nada de PowerShell, `tasklist`, `taskkill` ou WMI). A janela só é
      declarada fechada quando **(1)** o processo do Edge que foi aberto saiu **e (2)** o arquivo `lockfile` do perfil temporário, visto
      durante a sessão, sumiu e continuou sumido por 2 s (um `stat` do Node; qualquer erro diferente de "não existe" conta como em uso).
      - **Por que os dois:** medido com o Edge 158.0.4370.45 e perfil temporário, o `lockfile` apareceu em cerca de 0,2 s, permaneceu com
        a janela aberta e sumiu quando o processo foi encerrado; num segundo lançamento no mesmo perfil o processo saiu (código 0) com a
        janela ainda aberta. **O processo sozinho não basta.**
      - Processo saiu e perfil ainda em uso: a janela segue aberta e o aplicativo espera. Sinal nunca visto, ou perfil liberado com o
        processo preso: **"NÃO CONFIRMADO"** (código 5). Perfil ainda em uso na limpeza: a pasta **não é apagada**.
      - Em Ctrl+C ou queda do servidor, só o processo que o aplicativo abriu é encerrado (pela referência do Node).
      - **Limites:** o `lockfile` é um detalhe interno do Chromium, **não uma interface documentada**; uma versão do Edge sem ele daria
        "NÃO CONFIRMADO". Um sinal de vida enviado pela página foi considerado e **não implementado** (exigiria mudar `src/app`).
    - **Teste do pacote** (`desktop/portatil/testar-pacote.js`, com o `node.exe` do pacote, cópia fora do projeto, `APP_DADOS` temporária,
      `ENV_FILE` inexistente, Google desligado, fontes simuladas; o teste também não usa PowerShell nem consulta a lista de processos):
      - Edge **falso**: **25 de 25** verificações.
      - **Janela real** com perfil temporário (`--janela-automatica`): **31 de 31**. A página abriu inteira; o teste encerrou **somente o
        processo do Edge que abriu**; processo saído, perfil liberado, servidor encerrado, temporários apagados. **Isso não é o clique no X.**
        Duas execuções anteriores com janela real falharam por um critério errado do próprio teste (esperava um pedido que a página só
        faz ao digitar); nelas o fechamento, a limpeza e o servidor passaram.
      - **Janela real fechada pelo usuário no X** (`--janela`, 02/12/2026): **31 de 31**. A janela carregou a interface (12 pedidos), ficou
        aberta por cerca de 11 s; processo saído, perfil liberado, servidor encerrado, temporários apagados e trava solta. **Fonte:** o
        usuário informa que fechou no X e colou a saída do terminal; o assistente não viu a janela, e o teste não distingue o X de outra
        forma manual de fechar.
      - Nenhum bloqueio do Windows foi observado nessas execuções. O teste ainda usa o `cmd.exe` para rodar `iniciar.cmd --verificar`, e o
        gerador usa o `tar.exe` do Windows para extrair o Node; nenhum dos dois faz parte da confirmação do fechamento.
      - As conexões do processo do Edge não foram medidas; destino, protocolo e conteúdo seguem não identificados.
    - **Conclusão: verificação manual da seleção entre aberturas, pelo usuário (03/12/2026).** Comando, na pasta do projeto:
      `& .\dist-portatil\ConsultaPrefeituras-portatil-0.1.0-win-x64\runtime\node.exe desktop\portatil\testar-pacote.js --janela-selecao`
      (pacote com a seleção salva, 973 arquivos, Node 24.23.0; duas janelas reais, fontes simuladas, pasta de dados temporária).
      - **Saída colada pelo usuário: 42 de 42.** A seleção da 1ª janela foi gravada (1 município); a 2ª, em outra porta, pediu a seleção
        ao servidor e ela continuou gravada. Nas duas: fechamento confirmado, servidor encerrado, temporários removidos, nenhuma
        chamada recusada e nenhum bloqueio de rede, arquivo ou processo; pacote não alterado; a pasta real
        `%LOCALAPPDATA%\ConsultaPrefeituras` não foi criada.
      - **Na tela:** o usuário informa que o município fictício apareceu em "Municípios selecionados" quando a 2ª janela abriu. O teste
        não enxerga a tela, e o assistente não viu as janelas. A forma de fechar (X) não é distinguida pelo teste.
      - **Limite:** vale para este computador, com dados fictícios; não prova nada sobre os serviços reais. As conexões do processo do
        Edge não foram medidas.
    - **Depois da etapa 4: primeiro uso real assistido, com as fontes oficiais** (preparado em 03/12/2026; registrado em 07/12/2026):
      **executado pelo usuário, que relatou "TUDO deu certo".** Declaração geral: valores por fonte e itens do Excel não foram
      informados nem conferidos pelo assistente. Ficha em `docs/roteiro-primeiro-uso-real-pacote.md`. Não é a última etapa global.
    - **Antes de distribuir comercialmente** (não impede o pacote de teste): confirmar a licença do `worker-f` na revisão jurídica.
    - **Não executado:** Ctrl+C e fechamento do console numa sessão real; outro computador, sem Node instalado ou com outro
      antivírus.
    - **Pacote regerado com a licença do `worker-f`** (02/12/2026): teste com Edge **falso** **26 de 26**, incluindo a presença do texto e
      da nota. **Esse pacote novo não foi testado com janela real**: os testes com janela real acima são do pacote anterior (mesmo código
      de ciclo e iniciador).
    - **Suíte unitária:** 483 de 483 (Node 24.21.0 instalado, pasta temporária própria).
    - **Pacote regerado com a seleção salva** (03/12/2026; 973 arquivos): teste com Edge **falso** **31 de 31**, incluindo a seleção
      gravada numa abertura e lida na seguinte em outra porta, e nada dentro do pacote. O teste com janela real deste pacote veio
      depois, feito pelo usuário (ver "Conclusão"). Suíte unitária: **516 de 516**.

  - **Etapa 5a — instalação por usuário para uso interno (07/12/2026): IMPLEMENTADA, NÃO CONCLUÍDA** (há testes pendentes,
    abaixo). Opções aprovadas pelo usuário: programa por usuário, dados e
    exportações onde já estavam, atualização manual, sem assinatura e sem ferramenta de instalador.
    - **O que faz** (`desktop/portatil/instalacao.js`, chamado por `instalar.cmd` com o Node do pacote; sem administrador, PowerShell,
      outros processos, rede ou dependências): confere o manifesto → pega a **mesma trava do aplicativo** (recusa se estiver aberto) →
      copia **só o que o manifesto lista** para uma pasta temporária ao lado do destino → confere a cópia → renomeia a versão instalada
      para `anterior-<versão>-<data em UTC>` → coloca a nova em `%LOCALAPPDATA%\Programs\ConsultaPrefeituras\atual` → confere de novo.
      Falha depois de mover a anterior: ela volta. Se nem isso for possível, a mensagem diz onde ela está.
    - **Dados:** `%LOCALAPPDATA%\ConsultaPrefeituras` não é lida, copiada, alterada nem apagada. Pastas de dados misturadas ao programa
      ou ao pacote, e junção no lugar da pasta do programa, são recusadas.
    - **Atalho e desinstalação são manuais** (`LEIA-ME.txt`): apagar só a pasta do programa e o atalho; os dados permanecem.
    - **Versão do projeto: 0.2.0 nesta etapa; 0.3.0 desde 16/12/2026.** Cada entrega instalável precisa de um número novo.
    - **Candidato interno 0.3.0 (16/12/2026, a pedido do usuário; gerado e testado de forma isolada, NÃO instalado):**
      - `dist-portatil/ConsultaPrefeituras-portatil-0.3.0-win-x64` (fora do Git e dos backups), gerado sobre o commit `3c3ca2d` mais a
        troca do número de versão, com o Node 24.23.0 (SHA-256 do zip conferido). 985 arquivos, 93,8 MB.
      - **Manifesto e conteúdo:** `conferir-pacote.js` sem problemas; os 984 arquivos do manifesto conferidos em tamanho e SHA-256;
        `app/package.json` e `LEIA-ME` com 0.3.0; os 55 arquivos de `src/` e os 7 de `app/desktop/` idênticos aos do projeto.
      - **`npm.cmd test`: 741 de 741**, 48 arquivos, uma execução, sem falhas nem testes pulados. A única mudança em teste foi trocar, em
        `busca-dados-pessoais.test.js`, a asserção do número fixo 0.2.0 por "package.json e package-lock na mesma versão".
      - **`testar-pacote.js`: 37 de 37**, primeira execução desde o token de sessão, com o Node do pacote, Edge **falso**, fontes simuladas,
        Google desligado e pastas temporárias: 401 sem sessão, entrada de uso único, consulta, Excel, seleção entre duas aberturas,
        encerramento do servidor e pacote inalterado.
      - **Não feito:** instalar, atualizar por cima da 0.2.0, janela real do Edge (inclusive o cookie de sessão nele), conferir as telas,
        executar o `buscar-dados-pessoais.cmd` do pacote, outro computador, antivírus e consultas às fontes reais.
    - **Instalar e abrir num clique (17/12/2026, a pedido do usuário):**
      - `instalar-e-abrir.cmd`, gerado a partir de `desktop/portatil/instalar-e-abrir.js`. Sequência: arquivos do pacote → `iniciar.js
        --verificar` → Edge presente → se o manifesto instalado for idêntico, só abre → senão `instalar.js` → só com código 0 chama o
        `iniciar.cmd` instalado. O `.cmd` não copia, move nem apaga nada; PowerShell, administrador e rede não são usados.
      - Vai na raiz dos **próximos** pacotes (com o `LEIA-ME` ajustado). O candidato 0.3.0 **não foi regerado**: para ele há
        `dist-portatil/instalar-e-abrir-0.3.0.cmd`, o mesmo script apontando para a pasta ao lado (fora do Git e dos backups).
      - **Testes:** `instalador.test.js` e `pacote-portatil.test.js`, 33 (32 na primeira execução; um teste apagava um `node.exe` recém
        executado, foi corrigido e passou sozinho). O `.cmd` rodou no `cmd.exe` com o instalador de verdade, `LOCALAPPDATA` falso, trava de
        teste e abertura falsa. **Não validado:** o duplo clique no computador real, a abertura do aplicativo por ele e o antivírus.
    - **Versão interna 0.3.1 para várias máquinas (17/12/2026, a pedido do usuário):**
      - Antes disso, o 0.3.0 foi instalado neste computador pelo usuário, que relatou que os testes do roteiro passaram, inclusive a
        recusa da sessão numa aba normal do Edge (relato dele; o assistente não viu as telas).
      - Modelo inalterado: instalação por usuário do Windows, dados locais de cada pessoa, sem serviço compartilhado.
      - **Atalho:** `desktop/portatil/atalho.js` escreve o `.lnk` ([MS-SHLLINK], com `LinkTargetIDList`: só com `LinkInfo` o Windows não abriu)
        na Área de trabalho e no Menu Iniciar, apontando para `Programs\ConsultaPrefeituras\atual\iniciar.cmd`. Modo exclusivo: não altera
        arquivo existente nem cria pasta. Recusa do Windows ou do antivírus é informada, sem outra tentativa por outro meio.
      - **Falha fechada (17/12/2026, exigência do usuário):** o `iniciar.cmd` só é chamado se a instalação terminou bem **e** os dois atalhos
        existem e são os nossos (e, numa instalação, a falha desfaz a instalação). Pasta ausente, arquivo alheio com o mesmo nome, gravação recusada, atalho que some logo depois de gravado,
        `criar-atalho.js` ausente ou que não roda: "PAROU", sem abrir. Na recusa do segundo local, o primeiro é desfeito. O `LEIA-ME` não ensina
        mais a criar o atalho à mão. É comportamento do `.cmd`: `iniciar.cmd` e `instalar.cmd` continuam no pacote e não fazem essa conferência.
      - **Área de trabalho redirecionada (17/12/2026, a pedido do usuário):** o destino do atalho é o valor `Desktop` de
        `HKCU\...\Explorer\User Shell Folders`, lido com `reg.exe export` (não grava no registro, sem administrador; sai em UTF-16).
        **Até a 0.4.0 o comando criava um arquivo temporário:** `%TEMP%\consulta-prefeituras-XXXXXX\pastas.reg` (nome de pasta sorteado), com a chave
        inteira das pastas do usuário (caminhos, não só a Área de trabalho). O instalador lê o arquivo, **nunca o importa**, e apaga a pasta
        logo depois, também quando a leitura falha; um erro nessa remoção é ignorado, e se o processo for encerrado no meio (pelo antivírus,
        por exemplo) o arquivo pode ficar. **Desde a 0.4.1 é `reg.exe query`, sem arquivo** (ver o candidato 0.4.1). Valor ilegível,
        variável desconhecida, caminho não absoluto, pasta inexistente ou `reg.exe` bloqueado: "PAROU", sem segundo meio. Os atalhos passaram a
        ser o último passo da instalação (`instalar.js --com-atalho`): se falham, a versão nova é retirada e a anterior volta. O `instalar.cmd`
        continua instalando sem atalho. A consulta real foi executada uma vez, só leitura, com o código do pacote nesta máquina (Área de
        trabalho padrão); **OneDrive real não foi testado**.
      - **Entrega:** `dist-portatil/entrega-0.3.1/` (fora do Git e dos backups). SHA-256 do zip:
        `81b1e4487dde3e7cb40adcaf3ec3d25ea6e98373c3ef5c386749a6698d1a26d2`. O zip anterior (`7793e01a…`, sem o suporte ao OneDrive) está em
        `entrega-0.3.1-SUBSTITUIDA-NAO-ENTREGAR/`. O primeiro zip 0.3.1 (`442b4f78…`) abria o aplicativo após falha no atalho,
        foi reprovado e está em `entrega-0.3.1-REPROVADA-NAO-ENTREGAR/` (e o pacote dele em `…-REPROVADO-abria-apos-falha/`): **não entregar**. O manifesto interno não é assinado: a conferência de integridade
        na entrega é o hash do zip, informado por canal separado. O passo a passo da TI está em `PARA-A-TI.txt`.
      - **Testes (17/12/2026), com o código atual:** `instalador.test.js` + `pacote-portatil.test.js` 60 de 60; `testar-pacote.js`
        37 de 37; 33 de 33 verificações sobre o zip extraído, em perfis fictícios e pastas temporárias, com `iniciar.cmd` falso, trava de teste e
        consulta ao registro simulada (instalação nova, atualização por cima do pacote 0.3.0 real, recusa com a trava ocupada, dados fictícios
        idênticos, atalhos abertos pelo Windows sem reinstalar, Área de trabalho redirecionada com acento, e Área de trabalho indisponível em
        instalação nova e em atualização). Bloqueios foram
        simulados. A suíte inteira (753 de 753) rodou antes da correção, não depois. O pacote 0.3.0 não foi alterado.
      - **Não feito / não validado:** instalar o 0.3.1 num computador real, outro computador, antivírus e políticas da empresa, Área de trabalho
        redirecionada (OneDrive), perfis móveis, dois usuários na mesma máquina, publicar em compartilhamento e escolher ferramenta de distribuição.
    - **Candidato interno 0.4.0 (18/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA; NÃO instalado, NÃO distribuído.**
      Substitui o 0.3.1, que **não deve ser pilotado** (não tem a consulta do Registro de Irregularidade). Traz o instalador de um clique,
      o atalho com Área de trabalho redirecionada e o bloco do Transferegov.
      - **Pacote:** `dist-portatil/ConsultaPrefeituras-portatil-0.4.0-win-x64` (991 arquivos). **Entrega:** `dist-portatil/entrega-0.4.0/`
        (fora do Git e dos backups). SHA-256 do zip: `c4da7b677ef48ac4b551fbf6e367073dec4d7dd44790b37874c3cd7669584cfb`.
      - **Testes (18/12/2026):** **`npm.cmd test` 788 de 788** (49 arquivos, execução única) e **`testar-pacote.js` 37 de 37** (Edge falso,
        fontes simuladas, Google desligado). O teste do pacote **não passa pelo bloco do Transferegov**: à parte, o conector do pacote rodou
        com o Node do pacote contra a fonte falsa. Zip extraído idêntico ao pacote. Os pacotes anteriores não mudaram (hash de cada arquivo).
      - **Validações reais que faltam antes de distribuir:** (1) a TI resolver o **bloqueio do Kaspersky** observado num teste em outro
        computador (relato do usuário, 18/12/2026; versão e mensagem não registradas), sem desativar a proteção; (2) piloto em um
        computador, usuário comum: instalação nova e atualização por cima de versão anterior, atalho, janela real do Edge, telas e Excel;
        (3) Área de trabalho no OneDrive; (4) Transferegov pela tela com o site real, na rede da empresa (inclusive o host `idp`), em mais
        municípios (sem registro, mais de 15, outros estados); (5) licença do `worker-f` antes de distribuir fora da empresa.
    - **Candidato interno 0.4.1 (18/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA; NÃO instalado, NÃO distribuído.**
      Substitui o 0.4.0 (marcado na pasta de entrega, sem alterar o pacote). Só muda a leitura da Área de trabalho.
      - **Leitura:** `reg.exe query` só do valor `Desktop`, resposta em memória, nenhum arquivo. O `reg.exe` responde na página de código
        OEM (850 no Windows em português; conferido nesta máquina, inclusive com o console pai em UTF-8), então, **só quando há acento**, um
        segundo `reg query` lê `HKLM\...\Nls\CodePage`, valor `OEMCP`. Reconhecidas 850, 437 e 65001; outra, ou caractere que a página
        não tem (chega como "?"), faz o instalador parar. **Limite novo em relação ao `reg export`, que lia qualquer caractere.**
      - **Entrega:** `dist-portatil/entrega-0.4.1/`. SHA-256 do zip: `d822f5d5f4fa501b3b25f383e3ddde131d8abbad26033d3978a2ae1e2636ca35`.
      - **Testes (18/12/2026):** `instalador.test.js` 46 de 46 (na primeira execução, 45: o teste que renomeia o `node.exe` em uso falhou
        com `EBUSY` e passou na repetição); `pacote-portatil.test.js` + `versao-na-tela.test.js` 21 de 21; `testar-pacote.js` 37 de 37.
        Suíte inteira não rodada. Com o `reg.exe` real, só leitura, o módulo do pacote achou a Área de trabalho desta máquina (pasta
        padrão) e decodificou um valor do Windows com acento. **OneDrive real não testado.**
    - **Versão na tela (08/12/2026):** o código passou a mostrar a versão no rodapé (`docs/app-web-visualizacao.md`);
      `versao-na-tela.test.js` passou em 16/12/2026, tela não conferida. O pacote instalado 0.2.0 não tem isso; o candidato 0.3.0 tem.
    - **Testes executados (07/12/2026), sem fontes reais:**
      - **`npm.cmd test`: 528 de 528, nenhum pulado** (os 516 de antes mais os 12 de `tests/unitarios/instalador.test.js`). Inclui
        `app-simulado.test.js` e o teste que sobe o servidor do pacote, com o servidor isolado e fontes simuladas.
      - **`testar-pacote.js`: 31 de 31**, com um pacote 0.2.0 gerado para o teste (e apagado depois), Edge **falso**, fontes
        simuladas e `LOCALAPPDATA` falso. Por isso a verificação dele sobre a pasta real do usuário valeu só para a pasta falsa.
      - **`instalar.cmd`** de um pacote 0.2.0 em pasta temporária, com `LOCALAPPDATA` falso: recusa com a trava ocupada,
        instalação, atualização, `iniciar.cmd --verificar` e dados falsos intactos.
      - **Versão 0.2.0** coerente em `package.json`, `package-lock.json`, manifesto, `app/package.json`, pasta e `LEIA-ME`.
      - A falha de validação e o retorno à versão anterior foram exercitados só com falhas **simuladas**.
    - **Testes com rede (07/12/2026): duas execuções autorizadas; cada um dos 31 testes passou em uma delas** (não houve uma
      execução única da suíte inteira). Valem para o código-fonte, não para o pacote nem para a cópia instalada.
    - **Primeira execução: incompleta, com 1 falha.**
      - **Como:** código-fonte do commit `bc045ff` (não a cópia instalada nem o pacote), Node 24.21.0, os arquivos de `tests/rede/`
        um a um para parar na primeira falha. `ENV_FILE` inexistente, `GOOGLE_ROTAS_ATIVO=nao`, sem chave no ambiente; dados,
        exportações, cache e preferências em pastas temporárias. Uma guarda temporária, fora do projeto, recusava outros destinos
        e o acesso ao `.env` e aos dados reais.
      - **Resultado: 25 passaram e 1 falhou, de 26 executados.** `exportar` 2/2, `localidades-ibge` 1/1, `lote-pequeno` 2/2,
        `manual-servidor` 8/8, `rotas-google-servidor` 12/13. **Não executados** por causa da parada: `transferencias-correntes`
        (3) e `um-municipio` (1).
      - **Destinos reais** (82 requisições registradas pela guarda): `servicodados.ibge.gov.br` (41),
        `apidatalake.tesouro.gov.br` (32), `www.tesourotransparente.gov.br` (8) e `geoftp.ibge.gov.br` (1). A guarda não recusou
        nada; ela observa só o `fetch` e as funções comuns de arquivo do Node.
      - **Google:** só o "Google falso", com chave falsa; o teste de rotas liga o recurso internamente contra ele. Nenhuma
        requisição ao Google chegou à guarda.
      - **Falha:** teste "o recurso NAO guarda o resultado em lugar nenhum: nem em dados/, cache/, exportacoes/ nem na saida do
        servidor" (`tests/rede/rotas-google-servidor.test.js:229`): `municipios.json nao pode ter dado do Google`.
      - **Causa (análise sem repetir o teste):** o mesmo padrão, aplicado a outra cópia da lista do IBGE gravada na mesma
        execução, casa uma única vez: `330480` dentro do código IBGE `3304805` (São Fidélis-RJ); `330480` é a distância falsa,
        em metros. A lista passou a ser gravada no `CACHE_DIR` do teste no commit `7b1f35c` (02/12/2026). Indica **falso positivo
        do teste**, não dado do Google guardado nesse arquivo. Como o teste parou ali, os arquivos restantes e as conferências
        finais (só o contador em `dados/`; saída do servidor sem município nem valor) **não foram verificados** nesta execução.
    - **Correção do teste (07/12/2026).** Só o arquivo de teste mudou: os arquivos JSON passam a ser examinados campo a campo
      (nomes, números e textos), e em texto a distância só conta como número inteiro em si, não como parte de outro (como
      `3304805`); a conferência da saída do servidor segue a mesma regra. Há um teste novo do próprio detector (o arquivo passa
      de 13 para 14 testes; a suíte com rede, de 30 para 31).
    - **Segunda execução, depois da correção: 18 de 18, nenhuma falha, nenhum pulado.** `rotas-google-servidor` 14/14 (inclui o
      teste que falhou, agora até o fim, e o do detector), `transferencias-correntes` 3/3 e `um-municipio` 1/1. Mesmas condições
      de isolamento; a guarda ganhou a recusa de resolver nomes do Google, e o bloqueio foi conferido antes, sem rede, com pastas
      falsas. **Destinos reais** (66 requisições): `servicodados.ibge.gov.br` (58), `apidatalake.tesouro.gov.br` (4) e
      `www.tesourotransparente.gov.br` (4). Nenhum bloqueio registrado; o Google foi só o falso.
    - **Instalação real neste computador (registrada em 07/12/2026), feita e relatada pelo usuário.** O assistente não instalou,
      não abriu o aplicativo e não viu as janelas.
      - **Instalação limpa** (não havia instalação anterior): OK. No texto da janela do `instalar.cmd`, colado pelo usuário:
        "Instalado: versão 0.2.0.", em `Programs\ConsultaPrefeituras\atual`.
      - **Atalho criado à mão:** OK.
      - **Abertura da versão 0.2.0 pelo atalho:** OK.
      - **Seleção de municípios mantida:** OK.
      - **Rotas desligadas:** OK.
      - **Janela preta fechada junto com o aplicativo:** OK (o usuário primeiro respondeu "não" e depois esclareceu).
    - **Desinstalação à mão e reinstalação neste computador (registradas em 08/12/2026), feitas e relatadas pelo usuário.** O
      assistente não desinstalou, não instalou e não abriu o aplicativo; antes da exclusão, viu só uma captura da pasta `atual`,
      com o caminho e os 7 itens esperados.
      - **Removidos só a pasta `Programs\ConsultaPrefeituras\atual` e o atalho:** OK (a Lixeira não foi esvaziada).
      - **Pasta de dados `%LOCALAPPDATA%\ConsultaPrefeituras` continuou existindo**, sem nada apagado nela: OK.
      - **Reinstalação da mesma versão 0.2.0:** OK.
      - **Atalho recriado e aplicativo aberto por ele:** OK.
      - **Seleção de municípios mantida, rotas desligadas e janela preta fechada junto com o aplicativo:** OK.
      - **Não coberto por esse teste:** o procedimento do `LEIA-ME.txt`, que apaga a pasta `Programs\ConsultaPrefeituras`
        inteira; a preservação de pastas `anterior-...` (a instalação era limpa, então não se esperava nenhuma); e a atualização
        por cima de uma instalação existente (desinstalar e reinstalar não a exercita).
    - **Verificações ADIADAS (decisão do usuário em 08/12/2026) até o produto ter mais funcionalidades, inclusive a atualização de
      teste para 0.2.1.** Continuam pendentes e não testadas, e por isso **a etapa 5a NÃO está concluída:**
      - teste em outro computador;
      - atualização real por cima de uma instalação existente (só em pastas temporárias);
      - validação de bloqueio por antivírus (ou política que bloqueie programas em `AppData`);
      - validação de falha real durante a troca de pastas (processo morto, queda de energia).
    - **Limites:** o manifesto não é assinado (detecta cópia incompleta, não adulteração); se o processo morrer entre as duas
      trocas de nome, `atual` fica ausente e a anterior continua guardada, e instalar de novo resolve (conclusão da leitura do
      código, não testada); as versões anteriores se acumulam até serem apagadas à mão.
    - **Continua pendente:** etapas 6 a 8; confirmação jurídica da licença do `worker-f` antes de distribuição comercial. **Não é a
      última etapa global.**

#### Fase 9 — Configuração por cliente (M) — **parte das rotas IMPLEMENTADA em 15/12/2026 (`rotas-configuracao.test.js` e `env.test.js` passaram em 16/12/2026, tela não conferida)**
- **Implementado (versão reduzida, decisões do usuário em 15/12/2026):** os limites das rotas vêm do `.env` da instalação, pelo mecanismo
  existente: `GOOGLE_ROTAS_LIMITE_MENSAL` (1 a 300, padrão 300; **local a cada computador, nunca passa de 300, não limita o total da
  empresa**), `GOOGLE_ROTAS_INSTALACOES_ATIVAS` (padrão 10) e `GOOGLE_ROTAS_COTA_POR_MINUTO` (padrão 100), ambos **valores informados**, e
  `GOOGLE_ROTAS_COTA_DIARIA_INFORMADA` (padrão 100, **só para exibição**, informada, não verificada nem controlada). O intervalo **não é
  configurável diretamente**: sai de `60 × instalações ÷ (0,8 × cota por minuto)`, com piso de 7,5 s (e teto de 10 min como proteção).
  Ausência de configuração = padrões de sempre; **valor inválido bloqueia as rotas** com o motivo, antes de ler o contador e sem cair no
  padrão. Detalhes: `docs/app-web-etapa-06.md` ("Limites por cliente no `.env`"). **Continua pendente nesta fase:** nenhuma outra
  configuração por cliente (o assistente da primeira execução é a etapa 6 do instalador, separada), e o acompanhamento da cota diária no
  Google Cloud (sem responsável nem frequência definidos, por decisão do usuário). Itens abaixo: texto original do plano.
- **O quê:** tirar do código os valores que são nossos (limite de 300/mês, cotas exibidas de 100/100, intervalo entre consultas) e
  passar para uma configuração do cliente, com valores padrão seguros.
- **Por quê:** cada cliente terá a **própria chave, a própria conta de faturamento e as próprias cotas** no Google.
- **Ritmo por instalação:** calcular o intervalo a partir da cota por minuto do projeto do cliente e do número de instalações ativas
  (intervalo ≥ 60 × instalações ÷ (0,8 × cota por minuto)). Hoje o código usa **7,5 s fixo** (premissa de 10 instalações e cota de
  100/min); tornar isso configurável por cliente é desta fase.

## 5. Outros pontos da venda (não são LGPD, mas travam a venda)

- **Google:** cada cliente usa **o próprio projeto, a própria chave e a própria conta de faturamento**; não revender com a nossa chave.
  Todas as instalações da empresa usam a mesma chave, e as cotas são **do projeto**, compartilhadas por todos os computadores dela.
  Continua valendo a
  regra dos termos: **distâncias só na tela, nunca guardadas nem exportadas**. Conferir os termos do Google Maps Platform para
  revenda/uso por terceiros com o advogado.
- **Licenças das bibliotecas** (conferidas em 28/11/2026 nos `package.json` instalados): `write-excel-file` 4.1.1 **MIT**,
  `read-excel-file` 9.3.12 **MIT**, e as dependências internas `fflate`, `node-int64`, `saxen`, `unzipper-esm`, `worker-f` **MIT** e
  `graceful-fs` **ISC**. Licenças permissivas: em geral exigem manter o aviso de copyright e a licença junto do software.
- **Dados abertos** (IBGE, Tesouro Transparente/CKAN, Siconfi): **termos de uso e exigência de citação da fonte não verificados**.
  Conferir antes de vender.
- **Conferências do Transferegov:** são dados comerciais **do cliente**. O produto deve deixar claro que ficam com ele, no computador
  dele.
- **Indicadores:** o indicador B continua **pendente e independente** do A; não entra no produto até haver fonte primária.

## 6. Decisões que ainda dependem do usuário

1. A ordem e o ritmo das fases (sugestão: 1, 7, 2, 3, 4, 5, 6; e 8 e 9 quando a venda se aproximar).
2. Se haverá suporte com acesso aos dados do cliente (define o D4).
3. Quem será o advogado e o encarregado de dados.
4. Preço, forma de licença (por computador, por empresa, assinatura) e atualização.
5. Ferramenta do instalador (Fase 8).
6. *(Decidido: 7,5 s por computador, com a premissa de até 10 instalações ativas por projeto.)* Falta decidir como acompanhar a
   cota diária compartilhada no Google Cloud (quem olha e com que frequência).
7. *(Retenção decidida em 28/11/2026, ver Fase 4.)* Falta: a revisão jurídica antes de implementar exclusões; o que fazer quando um
   município chegar a 1.000 revisões (arquivamento ou aumento do limite). (Os textos que recomendavam cópia externa foram revistos em
   30/11/2026.)

## 7. Estado em 28/11/2026

- **Google rotas:** `GOOGLE_ROTAS_ATIVO=sim` no `.env` **local** (já estava assim desde 17/11/2026; conferido só o interruptor, sem
  ler a chave). Contador local: **1 de 300** em 2026-11. O `.env.example` continua com `nao`: **todo cliente novo começa desligado**.
- **Da seção 4, só as Fases 1 e 7 foram implementadas** (aviso nos campos livres; nenhuma telemetria formalizada em teste; ambas em 28/11/2026), **mais a versão inicial somente de leitura da Fase 5** (15/12/2026; busca local de linha de comando; os 4 arquivos de teste da etapa passaram em 16/12/2026, suíte inteira não executada). O intervalo entre consultas no código passou para **7,5 s** por computador (decisão do
  usuário; fora do roteiro da seção 4).

### Candidato interno 0.5.0 (21/12/2026)

Consulta do Transferegov integrada ao fluxo e incluída no Excel (abas "Transferegov (consulta)" e "Transferegov registros"). A
planilha passa a levar dados de ocorrências do município e das entidades listadas (CNPJ, ente, órgão): tratar o arquivo como
informação interna. `npm.cmd test` 809 de 809; `testar-pacote.js` 40 de 40 (Edge falso, fontes simuladas, Google desligado).
Gerado e **não instalado nem distribuído**; o bloqueio do Kaspersky segue pendente. Entrega em `dist-portatil/entrega-0.5.0/`.

### Candidato interno 0.6.0 (22/12/2026)

Sem gravação de resultados e sem Excel; abertura sem janela preta; aviso "O aplicativo parou" se o servidor cair com a janela aberta;
registro local sem caminhos, saída de erro do servidor nem resultados. `npm.cmd test` 750 de 750; `testar-pacote.js` 38 de 38 (Edge
falso, fontes simuladas, Google desligado). Gerado e **não instalado nem distribuído**. Falta validar no computador real: a abertura sem
janela, o aviso de queda no Edge e o antivírus. Entrega em `dist-portatil/entrega-0.6.0/`.

### Candidato interno 0.7.0 (22/12/2026)

Tela sem a conferência manual e sem a consulta por código (registros antigos preservados); selo "OK" animado; download das coordenadas
do IBGE com até 3 tentativas. `npm.cmd test` 713 de 713; `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado).
Gerado e **não instalado nem distribuído**. SHA-256 do zip `97d2ae084616dd975012fe4be47369bc6bf1caa2656175bc24d01ae50643d6b3`.

### Depois do 0.7.0: coordenadas dentro do programa (22/12/2026, fora de pacote)

As rotas deixaram de baixar as coordenadas do IBGE (`geoftp.ibge.gov.br` saiu dos destinos): tabela oficial do Censo 2022 no programa,
5.569 sedes e 26 capitais. `npm.cmd test` 702 de 702. **Nenhum pacote gerado**: o 0.7.0 não tem esta mudança; o próximo precisa de número novo.

### Candidato interno 0.8.0 (22/12/2026)

Rota junto com cada consulta de município ou lote; resumo do Transferegov junto das fontes; coordenadas dentro do programa.
Conferências manuais antigas: nenhum arquivo existia neste computador, nada apagado. `npm.cmd test` 711 de 711; `testar-pacote.js`
38 de 38 (Edge falso, fontes simuladas, Google desligado). Gerado e **não instalado nem distribuído**. Entrega em
`dist-portatil/entrega-0.8.0/`; SHA-256 do zip `3dff0a6efd52276e88da6a82cd35311658a21fc9ae050ef3206a28a2fe5ccddf`.
