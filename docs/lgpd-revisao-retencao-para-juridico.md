# Retenção dos dados locais — documento para revisão jurídica

> **Este documento NÃO é parecer jurídico** e **não declara conformidade** com a LGPD nem com qualquer outra norma. Ele descreve, em
> linguagem simples, o que o aplicativo guarda hoje e as decisões de produto tomadas pelo usuário, para que o **advogado ou encarregado
> de dados** as valide. **Antes de implementar qualquer exclusão ou retenção automatizada, a política precisa dessa validação.**
> Preparado em 01/12/2026 a partir de `docs/kit-lgpd-produto.md` (Fase 4) e `docs/lgpd-rascunho-inventario-de-dados.md`, e da leitura
> do código. **Nenhum dado real foi lido** (nem `dados/`, nem `exportacoes/`).

## 1. Contexto em poucas linhas

- O aplicativo é **instalado em cada computador**, sem servidor central e **sem login**. Cada instalação guarda os próprios dados.
- Ele consulta fontes públicas (IBGE e Tesouro) e, quando ligado, o Google Routes. **Não envia dados para o fornecedor** nem para
  serviços de análise (há um teste automático que confere isso).
- **Dados pessoais — o que o fluxo prevê e o que pode ser digitado:**
  - **Previsto no fluxo:** o aplicativo **solicita o nome do responsável** pela conferência, e esse nome **fica registrado** na
    conferência, no histórico de revisões, nas cópias de recuperação e nas exportações Excel.
  - **Sem login, o nome digitado não comprova a identidade** de quem fez a conferência: qualquer pessoa pode digitar qualquer nome.
  - **Campos de texto livre** (observações, fonte, endereço da página, tipo e descrição das ocorrências e os motivos) **aceitam qualquer
    texto**. O aplicativo **não bloqueia** dados pessoais ou sensíveis neles; os avisos exibidos junto a cada campo (desde
    28/11/2026) **apenas orientam**. Em 08/12/2026 o código ganhou um **alerta na tela** quando o texto tem o formato de CPF, e-mail
    ou telefone (testes ainda por executar): ele não impede o salvamento, não reconhece nomes nem dados sensíveis e pode errar.
  - Por isso, esses campos **podem acabar contendo dados pessoais ou sensíveis de terceiros**, e esse conteúdo **pode aparecer** nos
    registros, no histórico, nas cópias de recuperação, na quarentena e nas exportações.
  - Ou seja: o nome do responsável é o dado pessoal **previsto**, mas **não é necessariamente o único** que pode existir nos arquivos.
- Premissa do planejamento, **a validar**: a empresa que usa o aplicativo é a controladora; o fornecedor não recebe os dados.

## 2. Categorias de dados locais e o que o aplicativo faz hoje

| Categoria | Onde fica | O que o aplicativo faz hoje | Pessoal? |
|---|---|---|---|
| Conferências manuais (situação vigente) | `dados/transferegov-manual.json` | Nunca apaga. "Retirar" volta a "não conferido" e mantém o histórico. | Sim (responsável e textos livres) |
| Histórico de revisões | mesmo arquivo | Só cresce; não é podado. Ao chegar a **1.000 revisões** num município, novas revisões são **bloqueadas**, com mensagem explicando que nada foi apagado. | Sim |
| Cópias de recuperação das conferências | `dados/copias/` | Uma cópia **inteira** após cada gravação. **Já apaga automaticamente** as cópias além das **50 mais recentes** (rotação técnica existente; o limite é por quantidade, não por tempo). | Sim |
| Quarentena (arquivos inválidos) | `dados/*.corrompido-*.json` | Criada quando um arquivo de dados está inválido. **Nunca é apagada.** Desde 01/12/2026, **aviso** na tela após 90 dias. | Sim (conferências) / Não (contador) |
| Exportações Excel | `exportacoes/*.xlsx` | **Nunca apagadas.** Trazem responsável e observações. Desde 30/11/2026, **aviso** na tela após 90 dias. Cópias baixadas, enviadas por e-mail ou guardadas em outro lugar ficam fora do alcance do aplicativo. | Sim |
| Contador de consultas ao Google | `dados/rotas-google-contador.json` e cópias | Só números. **Já apaga automaticamente** as cópias além das **20 mais recentes**. | Não |
| Navegador | `localStorage` | Não recebe mais nada: nome do responsável desde 30/11/2026 e seleção de municípios desde 03/12/2026. As lembranças antigas são apagadas (a da seleção, depois de migrada). | Não |
| Seleção de municípios | `preferencias/selecao-municipios.json` | Só os municípios escolhidos; sobrescrito a cada mudança. Cópias de arquivo inválido (`*.corrompido-*`) **nunca são apagadas**. | Não (pode revelar interesse comercial) |
| Cache de fontes públicas | `cache/` | Dados públicos, sobrescritos ao renovar. | Não |
| Memória e registros | memória e console | Consultas em lote somem ao reiniciar. Não há arquivo de log nem registro de acesso. | Não |

## 3. Decisões do usuário aprovadas para orientar a implementação (28/11/2026)

1. **Exportações:** avisar depois de **90 dias**; exclusão **só manual e confirmada**; **nunca** apagar automaticamente.
2. **Quarentena:** avisar depois de **90 dias**; manter até a revisão; exclusão **só por ação explícita e confirmada**; nunca por prazo.
3. **Cópias de recuperação:** manter as **50 mais recentes e, além disso, pelo menos uma por dia dos últimos 30 dias** (até cerca de
   80 arquivos, cada um com o arquivo inteiro).
4. **Histórico:** **não apagar nem compactar** automaticamente; ao chegar a **1.000 revisões**, bloquear até decisão posterior
   (arquivar ou aumentar o limite).
5. **Navegador:** deixar de lembrar o nome do responsável.
6. **Registro de exclusões:** **não criar nesta fase**, porque sem login o aplicativo não consegue comprovar quem excluiu.
7. **Backup externo:** **não será configurado.**
8. **Revisão jurídica** antes de implementar exclusões ou retenção automatizada.

Os prazos de 90 dias e a cópia diária por 30 dias foram **sugeridos pelo assistente e aprovados pelo usuário**; não são orientação
jurídica.

## 4. O que já está implementado e o que não está

**Implementado (só avisos e ajustes; nenhuma exclusão nova):**
- Aviso nos campos de texto livre para não registrar dados pessoais de terceiros (não bloqueia o preenchimento).
- Mensagem clara quando o limite de 1.000 revisões bloqueia uma nova revisão (o bloqueio já existia).
- O navegador não lembra mais o nome do responsável.
- Aviso de exportações com mais de 90 dias (lista nome e data; não abre nem apaga).
- Aviso de arquivos em quarentena com mais de 90 dias (lista nome e data; não abre, não restaura, não apaga).
- Teste automático de que o aplicativo não envia dados para fora das fontes previstas.

**Não implementado (aguarda esta revisão ou decisão posterior):**
- Exclusão manual confirmada de exportações e de arquivos em quarentena.
- Regra de "uma cópia por dia dos últimos 30 dias" (hoje vale só a rotação das 50 mais recentes).
- Arquivamento ou aumento do limite de 1.000 revisões.
- Registro de exclusões; login e perfis; localizar ou anonimizar o nome de uma pessoa no histórico.

## 5. Riscos de perda de dados e de retenção

- **Sem backup externo:** falha de disco, roubo, formatação ou perda do computador podem causar **perda irreversível** das
  conferências, do histórico e das exportações daquela instalação. As cópias de recuperação ficam **no mesmo disco** e **não
  protegem** contra isso.
- **Exclusões são definitivas:** o aplicativo apaga arquivos sem passar pela Lixeira do Windows. Qualquer exclusão futura (manual ou
  automática) não terá volta.
- **Rotação automática já existente:** ao gravar a 51ª cópia, a mais antiga é apagada. Com muitas edições num dia, as cópias de dias
  anteriores podem sumir — por isso a decisão 3 propõe guardar uma por dia.
- **Retenção indefinida:** o histórico de revisões, a quarentena e as exportações não têm prazo de eliminação; podem guardar nomes e
  textos livres por tempo indeterminado. O histórico é verificado por hash e não pode ser editado por fora sem um mecanismo próprio.
- **Sem login:** não é possível comprovar quem registrou, alterou ou excluiu algo; o "responsável" é autodeclarado.
- **Cópias fora do aplicativo:** planilhas baixadas, enviadas por e-mail ou abertas em outro lugar não são controladas pelo aplicativo.
- **Bloqueio de trabalho:** um município que chegue a 1.000 revisões não aceita novas revisões até que se decida o que fazer.

## 6. Perguntas para validação

**Prazos de 90 dias**
1. O prazo de **90 dias** para avisar sobre exportações antigas é adequado? Deve haver um prazo **máximo** de guarda das exportações
   (e não só um aviso)?
2. O mesmo prazo de **90 dias** serve para os arquivos em **quarentena**, que podem conter os mesmos dados das conferências?

**Cópias locais**
3. Guardar **50 cópias mais uma por dia dos últimos 30 dias** é adequado, considerando que cada cópia contém todo o histórico, inclusive
   nomes? Há limite de tempo ou de quantidade que deva ser respeitado?
4. A rotação automática que **já apaga** cópias além das 50 mais recentes é aceitável, ou precisa de outro critério?

**Limite de 1.000 revisões**
5. Ao chegar a 1.000 revisões, é preferível **arquivar** o histórico antigo, **aumentar o limite** ou manter o bloqueio? Por quanto
   tempo o histórico de quem conferiu o quê deve ser mantido?

**Exclusões manuais**
6. A exclusão de exportações e da quarentena pode ser **só manual, com confirmação**, por qualquer pessoa que use o computador (não há
   login)? Que cuidados são esperados antes de liberar esse recurso?
7. Como tratar o pedido de uma pessoa para **excluir ou anonimizar o próprio nome** no histórico, que hoje não pode ser alterado?

**Registro de exclusões**
8. É aceitável **não registrar** as exclusões nesta fase, dado que sem login o registro não identificaria quem excluiu? Se for
   necessário registrar, o que deve constar (data, tipo, nome do arquivo) e por quanto tempo?

**Backup**
9. A decisão de **não ter backup externo** é aceitável diante do risco de perda irreversível? Se não for, que cuidado mínimo deve ser
   orientado à empresa?

## 7. Próximos passos sugeridos

- O advogado ou encarregado de dados responde às perguntas da seção 6.
- O usuário confirma ou ajusta as decisões da seção 3 com base nas respostas.
- Só então as exclusões e a regra de cópias diárias são implementadas, uma por vez, com testes e documentação.

Fontes internas: `docs/kit-lgpd-produto.md` (Fase 4) e `docs/lgpd-rascunho-inventario-de-dados.md`.
