# Rascunho: inventário de dados, retenção e pontos de LGPD

> **RASCUNHO para o jurídico/encarregado de dados (DPO) da empresa. Não é parecer jurídico nem política aprovada.**
> Montado em 23/11/2026 **só a partir da leitura do código e da documentação** do projeto. **Nenhum dado real foi lido** (nem `dados/`, nem `.env`, nem exportações). Onde aparece "**decisão pendente**", a escolha é da empresa; os números de prazo são **exemplos para discussão**, não recomendação.

## 1. Propósito e limites

- O aplicativo hoje roda **só em um computador (127.0.0.1)**, sem login. Este rascunho descreve o que ele guarda **hoje** e o que passaria a existir se for usado por outras pessoas. *(Atualização de 28/11/2026: o usuário decidiu por **instalação independente em cada computador, sem servidor central**. Cada instalação guarda os próprios dados, histórico, exportações, fila e contador; nada é compartilhado pela empresa. O que abaixo cita "servidor compartilhado", proxy ou instância única do servidor fica **fora do plano atual**. Ver `docs/kit-lgpd-produto.md`.)*
- **Dados comerciais** (conferências manuais do Transferegov e planilhas exportadas) pedem **sigilo e controle de acesso**, mas não são, por si, dados pessoais.
- **Dados pessoais** são os ligados a uma pessoa física identificável: no aplicativo, sobretudo o **nome do responsável** pela conferência (e, no futuro, login, e-mail, hora das ações e IP nos logs).
- Dados de prefeituras vindos de IBGE, Siconfi, CAPAG e CAUC são de **entes públicos** (pessoas jurídicas) e **não são dados pessoais**.
- **Nenhuma telemetria no código do aplicativo** *(registrado em 28/11/2026; esclarecido em 02/12/2026)*: o código do aplicativo não envia
  dados para o fornecedor nem para serviços de análise, erro, anúncio ou estatística. O servidor local só chama as fontes públicas (IBGE e
  Tesouro) e, sob demanda e só quando ligado, o Google Routes. Isso é conferido por um teste automático
  (`tests/unitarios/sem-telemetria.test.js`; lista de destinos em `docs/kit-lgpd-produto.md`, Fase 7). **A ausência de telemetria testada
  refere-se ao código do aplicativo, não ao comportamento interno do Microsoft Edge.**
- **Código da página do aplicativo e processo do Microsoft Edge** *(decisão do usuário em 02/12/2026: aceitar que o processo do Edge faça
  conexões externas)*:
  - o **código da página do aplicativo** faz suas chamadas funcionais ao **servidor local**;
  - o **comportamento do processo do Edge** é outra coisa: ele pode abrir conexões externas, e o teste acima não as observa;
  - na validação do protótipo de janela dedicada (02/12/2026) foram observadas **duas conexões TCP atribuídas ao processo do Microsoft Edge,
    para um IP na porta 443**. **O destino, o protocolo, o conteúdo e a causa não foram determinados.** O protótipo iniciou o Edge: **não se
    afirma que as conexões eram independentes desse lançamento**;
  - **não se afirma que dados do aplicativo foram enviados, nem que foi comprovado que nenhum dado foi enviado.**

## 2. Inventário (o que existe no código hoje)

| # | Item | Onde fica | O que contém | Pessoal? | Comercial? | Observação (confirmada no código) |
|---|---|---|---|---|---|---|
| 1 | Conferências manuais do Transferegov | `dados/transferegov-manual.json` (fora do Git e dos backups de código) | Por município e por revisão: situação, quantidade de ocorrências, ocorrências (tipo, descrição até 1.000 caracteres, datas, situação), fonte e URL consultadas, data da conferência, **responsável (2 a 80 caracteres, autodeclarado)**, motivo de não confirmar, **observações (até 2.000 caracteres, texto livre)**, motivo da alteração, versão e hora do registro | **Sim**: nome do responsável; o texto livre pode conter nomes, telefones etc. | **Sim** | Histórico **só cresce**: "Retirar" volta ao estado "não conferido" e **preserva** as revisões; **não existe exclusão real**. Até 1.000 revisões por município. Há hash SHA-256 contra corrupção acidental (não contra adulteração). |
| 2 | Cópias de recuperação das conferências | `dados/copias/` | Cópia datada do item 1 após cada gravação; guarda as **50 mais recentes** | Sim (mesmo conteúdo) | Sim | Ficam **no mesmo disco** do original. Arquivo inválido vai para quarentena (`transferegov-manual.corrompido-*.json`); **não há rotina de limpeza** da quarentena descrita. |
| 3 | Planilhas Excel exportadas | `exportacoes/*.xlsx` (fora do Git) | Abas Resumo, Detalhes, Transferegov (manual), Transferegov ocorrências etc., incluindo **responsável (autodeclarado)**, **observações** e "Conferido em … por …" | **Sim** | **Sim** | **Nunca são apagadas** pelo aplicativo. O nome do arquivo (id do lote + data) não tem dado pessoal. **Sem valores do Google** (proibido pelos termos). Qualquer pessoa com acesso à porta baixa pelo endereço `/api/exportacoes/<nome>`. **Também ficam em `exportacoes/` os relatórios `busca-dados-pessoais_*.json` da busca de dados pessoais** (só os campos que casaram, sem o termo buscado; nome só com data e hora; sem download pelo aplicativo; identificados no aviso de 90 dias só por nome e data; nunca apagados pelo aplicativo). |
| 4 | Seleção de municípios | `preferencias/selecao-municipios.json` (fora do Git, dos backups e do pacote). *(Até 03/12/2026: `localStorage` do navegador, que hoje não recebe mais nada.)* | Versão do formato e municípios escolhidos (código, nome, UF). Cópias `*.corrompido-*` se o arquivo ficar inválido. *(Até 30/11/2026 o navegador guardava também o **último responsável digitado**; a chave antiga é removida ao abrir.)* | Não (desde 30/11/2026) | **Pode** revelar interesse comercial | Fica em cada computador. Rotas do Google **não** são guardadas. |
| 5 | Contador mensal de rotas do Google | `dados/rotas-google-contador.json` e `dados/rotas-google-contador-copias/` | **Só números** (mês, contagem, histórico mensal, verificação) | Não | Não | Sem município, valor, distância ou coordenada. |
| 6 | Chave da API do Google | `.env` (fora do Git); só na memória do servidor depois de lida | Segredo de acesso, não dado de pessoa | Não | Sim (segredo e custo) | Nunca no navegador, em log ou URL; removida de `process.env` depois da leitura. |
| 7 | Cache de dados públicos | `cache/` (fora do Git) | Lista de municípios do IBGE e pontos de localidades (públicos) | Não | Não | |
| 8 | Memória do servidor | Só RAM | Lotes de consulta (dados públicos), cache de fontes, estado do lote | Não | Parcial (a seleção do que se consulta) | Perdida ao reiniciar. |
| 9 | Logs do servidor | Console (`console.log/warn/error`) | Mensagens fixas e erros técnicos (ex.: "rotas google DESLIGADO", falhas de gravação) | Não (conferido por busca no código: **15 pontos**, nenhum imprime responsável, observação ou corpo de requisição) | Não | **Não há log de acesso HTTP** hoje. |
| 10 | Dados enviados ao Google | Chamada à Routes API (quando ligada) | Coordenadas da sede do município e da capital; chave no cabeçalho | Não | Sim (uso e custo) | Resultado **só na tela**; nada de pessoa vai ao Google. |

### Passaria a existir com login e servidor compartilhado (ainda não implementado)

| Item | Dado pessoal esperado | Comentário |
|---|---|---|
| Cadastro de usuários | Nome, login/e-mail, perfil, hash da senha, datas | Precisa de regra de criação, desativação e exclusão. |
| Responsável da conferência vindo do login | Identificação real de quem registrou | Substitui o texto autodeclarado; vira dado pessoal controlado. |
| Trilha de auditoria (se criada) | Usuário, ação, município, hora | **Nunca** valores de distância do Google. |
| Logs de proxy/servidor web | IP, usuário, URL, hora | Definir retenção; **não** registrar corpo de resposta (rotas do Google). |
| Sessões e cookies | Identificador de sessão | Expiração e cookie seguro. |

## 3. Pontos de atenção (o que mais pesa nas decisões)

1. **Histórico imutável vs. eliminação/anonimização.** Como o histórico só cresce e é verificado por hash, apagar ou anonimizar um nome gravado exige um **mecanismo próprio** que hoje não existe.
2. **Campos de texto livre.** `observações` e `motivo da alteração` podem receber dados pessoais de terceiros sem querer (contato de servidor, prefeito etc.). *(Atualização de 28/11/2026: há **aviso** visível junto a cada campo de texto livre da conferência, e uma nota no Excel; **não há bloqueio**, e os registros gravados antes não foram alterados. Ver `docs/kit-lgpd-produto.md`, Fase 1.)*
3. **Responsável autodeclarado.** Qualquer nome pode ser digitado; o registro **não prova** quem agiu. Com login, isso muda.
4. **Exportações sem retenção** e sem controle de acesso por arquivo.
5. **Cópias no mesmo disco**; **não será configurado backup externo** (decisão do usuário de 28/11/2026). Falha, roubo ou perda do computador pode causar a perda dos dados daquela instalação; as cópias locais não protegem contra isso.
6. **Sem log de acesso** hoje: não é possível saber quem leu ou baixou o quê.

## 4. Retenção: proposta de partida (decisão pendente de cada linha)

| Item | Hoje | Opções a discutir (exemplos, não recomendação jurídica) | Decisão |
|---|---|---|---|
| Histórico das conferências (1 e 2) | Indefinido, sem exclusão | Manter pelo tempo de utilidade comercial/contratual; definir se o nome é anonimizado quando a pessoa sai | Pendente |
| Cópias de recuperação (2) | 50 mais recentes | Manter a regra; **sem cópia externa** (decisão do usuário: não haverá backup externo; as cópias ficam no mesmo disco e não protegem contra a perda do computador) | Decidido em 28/11/2026: 50 mais recentes + 1 por dia dos últimos 30 dias (`docs/kit-lgpd-produto.md`, Fase 4; não implementado) |
| Quarentena de arquivos inválidos (2) | Sem limpeza; desde 01/12/2026 a tela **avisa** os arquivos com mais de 90 dias (só aviso, sem apagar) | Apagar depois da análise, com registro | Decidido em 28/11/2026: aviso aos 90 dias (feito) e exclusão só explícita e confirmada (não implementada; aguarda revisão jurídica). Ver `docs/kit-lgpd-produto.md`, Fase 4 |
| Exportações (3) | Nunca apagadas; desde 30/11/2026 a tela **avisa** as que têm mais de 90 dias (só aviso, sem apagar) | Apagar após N dias (exemplo: 90) ou após uso; ou mover para pasta com acesso restrito | Decidido em 28/11/2026: aviso aos 90 dias (feito) e exclusão só manual e confirmada (não implementada; aguarda revisão jurídica). Ver `docs/kit-lgpd-produto.md`, Fase 4 |
| Seleção de municípios (4) | Até a pessoa mudar ou apagar o arquivo; a quarentena não é limpa | Manter só o necessário; orientar em computadores compartilhados | Pendente |
| Logs com IP/usuário (futuro) | Não existem | Prazo curto e finalidade de segurança | Pendente |
| Contas de usuários (futuro) | Não existem | Desativar ao desligamento; apagar ou anonimizar depois de N meses | Pendente |

## 5. Papéis (a preencher pela empresa)

| Papel | Quem | Observação |
|---|---|---|
| Controladora | A empresa | Decide finalidade e meios. |
| Encarregado/DPO | **A definir** | Canal com titulares e com a ANPD. |
| Operador/TI | **A definir** | Servidor, backup, certificado. |
| Administrador do aplicativo | **A definir** | Cria usuários e liga o Google. |

## 6. Direitos dos titulares (proposta de fluxo, a validar)

Quem pode ser titular: **funcionários** cujo nome aparece como responsável e **terceiros** citados em textos livres. Fluxo sugerido: pedido ao encarregado → localizar o nome no histórico → resposta no prazo definido pela empresa. **O que o sistema consegue hoje:** buscar manualmente no arquivo e, desde 15/12/2026 (versão inicial; `exportacoes-relatorios-na-tela.test.js` passou em 16/12/2026, 7 de 7; seguem sem validação a suíte inteira, o `.cmd` em pacote real e a tela no navegador), **uma busca local de linha de comando, somente leitura** (`buscar-dados-pessoais.cmd` no pacote; `npm.cmd run dados-pessoais:buscar` no projeto). Ela pesquisa o responsável e os textos livres de todas as revisões do arquivo **atual** de conferências e grava um relatório JSON em `exportacoes/`; **não pesquisa** cópias de recuperação, quarentena nem planilhas (só lista nomes e datas), **não comprova a identidade** de quem pede ou opera a busca (sem login), pode ter falsos positivos e negativos, e o resultado vazio não prova ausência de dados. O **termo buscado não é gravado** (nem no relatório, nem no nome, nem em histórico); o relatório **ainda é uma nova cópia de dados pessoais** (os campos que casaram) e não é resposta ao titular nem parecer jurídico. **O que não consegue:** corrigir ou apagar um nome sem rever a integridade do histórico (Fase 6).

## 7. Segurança (ligação com a análise de prontidão)

HTTPS; login e perfis (consulta, conferência, administrador); disco criptografado; chave do Google só no servidor, com permissão de arquivo; instância única do servidor (o contador só serializa dentro de um processo). *(Atualizado em 30/11/2026: **não haverá cópia externa** de `dados/` e `exportacoes/`, por decisão do usuário; os dados e as cópias de recuperação ficam só no computador, e falha, roubo ou perda do equipamento pode causar a perda dos dados daquela instalação.)*

## 8. Incidentes (a preencher)

Quem identifica, quem decide, quem comunica o encarregado, a ANPD e os titulares, e em quanto tempo. **O jurídico informa os prazos aplicáveis**; este rascunho não os fixa.

## 9. Perguntas para o jurídico/DPO

1. Qual a **base legal** adequada para registrar o nome de quem conferiu (rastreabilidade, segurança, execução do trabalho)?
2. Como tratar o **histórico que não pode ser apagado**: anonimizar o nome ao desligar a pessoa? Por quanto tempo manter?
3. É preciso **aviso aos funcionários** de que as ações são registradas?
4. Quais **prazos de retenção** valem para histórico, exportações, logs e backups?
5. Os **campos livres** podem conter dados pessoais de terceiros? Se não, como proibir e fiscalizar?
6. Há **cláusula de sigilo** para quem acessa as conferências e as exportações?
7. O **Excel** pode sair da empresa (e-mail, clientes)? Com que cuidados?
8. Quem é o **encarregado** e qual o canal para pedidos de titulares?
9. Preciso de **registro das operações de tratamento** formal para este sistema?

## 10. Decisões de produto que dependem disto (nada foi implementado)

- Responsável **vir da sessão** (login) em vez de texto livre.
- Mecanismo de **anonimização** do nome no histórico.
- **Aviso e/ou bloqueio** de padrões como CPF, e-mail e telefone nos campos livres. *(O aviso fixo junto aos campos foi feito em 28/11/2026; um alerta na tela por formato de CPF, e-mail e telefone, em 08/12/2026, ainda com os testes por executar. Bloqueio não.)*
- **Limpeza ou arquivamento** das exportações.
- **Trilha de auditoria** sem valores do Google, e logs de acesso com retenção definida.
- Acesso às exportações **por perfil**.

## 11. Fora do escopo e não verificado

- Não é parecer jurídico; a redação final é do jurídico/DPO.
- Não foi aberto nenhum dado real; o conteúdo de `dados/` e `exportacoes/` não foi inspecionado.
- Não foram verificados o `.env`, o ambiente de execução, o Windows nem políticas já existentes na empresa.
- O indicador B continua **pendente e independente**; nada neste rascunho o toca.
