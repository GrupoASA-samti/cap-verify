# Consulta de dados de prefeituras brasileiras

## Objetivo

Aplicação em **Node.js (JavaScript, módulos ES, Node 18+)** que reúne dados
públicos de prefeituras brasileiras, por município, e os **mostra somente na tela** (ver "Decisões de 22/12/2026"). Município de referência para validação: **Tauá-CE (código IBGE
2313302)**.

Campos desejados: município e UF; irregularidades/inadimplências (quantidade,
situação, datas); população estimada (com ano); **dois indicadores financeiros do
IBGE, distintos**: (A) "Transferências correntes (Percentual em relação às receitas
correntes brutas realizadas)" e (B) "Percentual das receitas oriundas de fontes
externas" (A **implementado, calculado**, 2025; B **pendente**; ver abaixo); nota CAPAG; % DCL/RCL; % despesa com
pessoal; distância rodoviária até a capital estadual (**só na tela**, pelo Google Maps,
**desligada por padrão**; nunca exportada para o Excel: ver etapa 6).

Detalhes e histórico: `README.md`, `docs/etapa-NN-*.md` e
`docs/regras-do-projeto.md` (regras trazidas da memória do claude.ai).

## Decisões de 22/12/2026 (prevalecem sobre tudo o que vem depois neste arquivo)

- **Resultados consultados (IBGE, Siconfi, CAPAG, CAUC, Transferegov) só na tela e na memória.** Nada em disco: sem cache em arquivo,
  histórico ou exportação. **Não reintroduzir Excel** nem gravação de resultados. Os caches de municípios e de localidades do IBGE
  agora são só em memória: sem IBGE ao abrir, a busca fica indisponível.
- **Excel removido:** geração, botões, lista "Exportações anteriores" e rotas de exportar e baixar. `write-excel-file` ficou só em
  `devDependencies` (monta a planilha falsa da CAPAG nos testes). Tudo abaixo sobre abas, exportação ou `cache/` em arquivo é histórico.
- **Nada existente foi apagado nem migrado:** planilhas em `exportacoes/`, arquivos antigos em `cache/`, conferências, seleção e
  preferências ficam como estão. O aviso dos arquivos com mais de 90 dias continua. **Não mudar o armazenamento da conferência manual,
  da seleção ou das preferências sem confirmar com o usuário.** A busca de dados pessoais segue gravando o relatório dela em `exportacoes/`.
- **Tela:** saíram a coluna "Transferegov (manual)" do lote e o item de irregularidades das "Pendências". O resto da conferência manual
  e as **rotas continuam**.
- **Janela preta (pacote):** `iniciar.cmd` abre o aplicativo num processo sem console; a janela fecha quando o Edge abre e fica aberta,
  com o motivo, se não abrir. Registro em `%LOCALAPPDATA%\ConsultaPrefeituras\registro\aplicativo.log` (só mensagens do iniciador e
  falhas do Node, nunca resultados). `iniciar.cmd --visivel` mantém a janela. Os processos continuam visíveis no Gerenciador de Tarefas;
  **nunca usar a ocultação para contornar antivírus ou política da empresa**. O atalho não mudou. **Não testado em janela real.**
  A janela preta só fecha quando o Edge **usa o perfil** (não basta o processo ter sido iniciado). Se o servidor cair com a janela aberta,
  o mesmo Edge abre o aviso "O aplicativo parou" (HTML fixo, temporário, com o caminho do registro) e a janela anterior não é morta.
  O registro não leva caminhos, saída de erro do servidor nem pilha do Node (o detalhe só aparece com `--visivel`). Ele é zerado no início
  quando passa de 200 KB; cada abertura grava poucas linhas. Fechar a janela preta enquanto abre **não** cancela a abertura.
- **Mini mapa: NÃO PLANEJADO, retirado do roadmap (decisão do usuário em 23/12/2026).** Seria apenas visual e criaria complexidade de
  serviço externo (chave de navegador, restrições, faturamento, configuração e manutenção). Vale também para alternativas de mini mapa que
  dependam de serviço externo. **Não propor nem implementar.** As rotas atuais continuam; a chave do servidor nunca vai ao navegador.
- **Relato do usuário (22/12/2026):** instalou a 0.4.1; testou a 0.5.0 e os testes de uso deram certo (sem detalhe por item). Nada disso
  vale para o código posterior à 0.5.0, que **não foi instalado nem visto em tela** (está no candidato 0.6.0, abaixo).
- **Testes deste código (22/12/2026):** a saída da primeira falha não foi guardada. Repetindo a suíte, falhou uma vez o teste do
  instalador que renomeia o `node.exe` do pacote falso (`EBUSY`); o teste agora insiste no renomear. `test:rede` e `testar-pacote.js`
  foram ajustados e **não executados**.

- **Candidato interno 0.6.0 (22/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.**
  Substitui o 0.5.0 para validação. Entrega em `dist-portatil/entrega-0.6.0/`; SHA-256 do zip
  `320f519f10ec9412a63b3a7885b66168bbed6dd62aac2adf1feb1454338ce69b`. `npm.cmd test` 750 de 750; `testar-pacote.js` 38 de 38 (Edge falso,
  fontes simuladas, Google desligado); testes de processos do iniciador 3 de 3 com os arquivos e o `node.exe` do pacote. `test:rede` não
  rodado. Pacotes anteriores não alterados. Kaspersky continua pendente.

- **Validação da 0.6.0 (relato do usuário, 22/12/2026):** instalou; os demais testes passaram (sem detalhe por item).
- **Tela, pedido do usuário em 22/12/2026 (prevalece sobre o que este arquivo diz da conferência manual na tela):** saíram **a conferência
  manual do Transferegov inteira** (painel, bloco no resultado, botões, selos, filtro; `public/manual.js` apagado) e a **consulta por código
  IBGE**. **As rotas do servidor `/api/transferegov-manual`, o armazenamento e os registros já gravados continuam intactos.** O aviso de
  quarentena passou para o painel do lote. O selo "ok" virou **OK**, com um check virando OK quando fica pronto. `npm.cmd test` 709 de 709
  (os testes da tela removida foram apagados). A animação foi conferida só em quadros parados, **não em movimento**.
- **Autorização do usuário para testes reais das rotas do Google (22/12/2026):** pode consumir consultas, **sem passar do limite de 300/mês**.
  Continua proibido criar chave ou mexer em faturamento. Feito em 22/12: 3 chamadas pelo app local (Tauá 343,5 km, Sobral 246,2 km, Sousa
  434,5 km); a primeira tentativa de Tauá não chamou o Google porque as coordenadas do IBGE não vieram (repetida, funcionou).

- **Coordenadas do IBGE (22/12/2026):** falha passageira (rede, HTTP 429/5xx) é repetida até 3 vezes (1 s e 3 s); tempo esgotado não; sem
  coordenadas a falha é lembrada por 30 s e nada vai ao Google. A causa exata da falha vista no teste de Tauá não foi registrada.
- **Candidato interno 0.7.0 (22/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.**
  Substitui o 0.6.0 para validação. Entrega em `dist-portatil/entrega-0.7.0/`; SHA-256 do zip
  `97d2ae084616dd975012fe4be47369bc6bf1caa2656175bc24d01ae50643d6b3`. `npm.cmd test` 713 de 713; `testar-pacote.js` 38 de 38 (Edge falso,
  fontes simuladas, Google desligado); processos do iniciador 3 de 3 com os arquivos e o `node.exe` do pacote. `test:rede` não rodado.
  Kaspersky continua pendente.

- **Rotas ligadas no app instalado neste computador (22/12/2026, a pedido do usuário):** `.env` copiado para a pasta de dados do app (sem
  mostrar a chave) e contador próprio criado em 0 de 300, separado do contador do projeto. **O pacote não tem como criar esse contador**:
  em outro computador, só o `.env` não basta.

- **Coordenadas das rotas dentro do programa (22/12/2026, a pedido do usuário; substitui o download descrito na etapa 6 e acima):**
  `src/connectors/localidades-ibge/tabela-2022.js` (5.569 sedes e 26 capitais, Censo 2022; gerada por `exemplos/gerar-tabela-localidades.js`,
  sem editar à mão). Sem download nem alternativa: código ausente = indisponível, sem chamar o Google. `npm.cmd test` 702 de 702. **Sem pacote**
  (o usuário está no piloto do 0.7.0, que não tem isto). Remover as conferências antigas fica para depois do piloto.

- **0.8.0, a pedido do usuário (22/12/2026; prevalece sobre "rotas só no botão" abaixo; o usuário informou que terminou o piloto do 0.7.0):**
  (1) a **rota acompanha cada consulta** de município ou lote iniciada pela pessoa (só na tela; o que já está na tela não é reconsultado;
  cota/chave recusada para a fila; limites e contador iguais; `public/rotas.js`); (2) o **resumo do Transferegov virou caixa junto das
  fontes**; (3) coordenadas dentro do programa. **Conferências manuais antigas:** procuradas por nome em `dados/` (projeto e app instalado):
  **não existia nenhum arquivo, nada foi apagado**; as rotas do servidor `/api/transferegov-manual` e o código de armazenamento continuam.
- **Candidato interno 0.8.0 (22/12/2026): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.** Entrega em
  `dist-portatil/entrega-0.8.0/`; SHA-256 do zip `3dff0a6efd52276e88da6a82cd35311658a21fc9ae050ef3206a28a2fe5ccddf`. `npm.cmd test` 711 de 711; `testar-pacote.js` 38 de 38; `test:rede` não rodado.
  Rotas automáticas e tela não conferidas com Google real nem no navegador.

- **0.8.1, correção antes de instalar (23/12/2026, a pedido do usuário; prevalece sobre tudo abaixo sobre conferência manual):** o
  **servidor não tem mais** as rotas `/api/transferegov-manual` nem código que grave ou altere conferências (`manual-armazenamento.js`,
  `manual-servico.js` e os testes deles apagados). Sobrou só a **leitura** (`manual-leitura.js` + `manual-modelo.js`) para a busca de dados
  pessoais na linha de comando, que o servidor não carrega (teste `conferencias-removidas.test.js`). Seleção, preferências, contador,
  relatórios da busca e planilhas não mudaram; nenhum dado do usuário foi apagado. **Não reintroduzir.** Rotas continuam automáticas:
  uma chamada por município, até 30 por lote; os 300/mês são **de cada computador**, não um controle da cota de todas as máquinas.
  **Candidato 0.8.1: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído** (substitui o 0.8.0). Entrega em
  `dist-portatil/entrega-0.8.1/`; SHA-256 do zip `dbaeb11dfe9c41d0c2c879522e15f4970804ed080253fed35709dbcd16fc0f12`. `npm.cmd test` 649 de 649;
  `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado.

- **0.8.3 (23/12/2026, a pedido do usuário; substitui o 0.8.2, que tinha cache em memória e NÃO deve ser instalado):** sem cache de rotas
  no servidor nem no navegador; **cada consulta iniciada pela pessoa consulta a rota de novo** (substitui o "o que já está na tela não é
  reconsultado" da 0.8.0). Recarregar não consulta rota. Com distância na tela há aviso e o navegador pergunta antes de atualizar ou
  fechar (o texto dessa pergunta é do navegador). Nova consulta recusada não apaga o valor exibido. Transferegov sem registros em
  consulta completa mostra **"SICONV OK — ausência de registros não comprova regularidade"**; parcial ou falha nunca viram OK.
  **Candidato 0.8.3: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.** Entrega em `dist-portatil/entrega-0.8.3/`;
  SHA-256 do zip `f0d8c72fe55433a3e7c1d497474543de67a180e6c6da563236c0250f331e2630`. `npm.cmd test` 653 de 653; `testar-pacote.js` 38 de 38 (Edge falso,
  fontes simuladas, Google desligado); `test:rede` não rodado. O pacote 0.8.2 continua no disco, só como registro.

- **Relato do usuário (23/12/2026):** testou o candidato 0.8.3 e os testes deram certo (relato geral, sem verificações detalhadas). Depois
  apontou um problema visual: a rota de um município consultado sozinho, após outros, aparecia abaixo do painel.
- **0.8.4 (23/12/2026, a pedido do usuário):** toda rota aparece **só no painel "Rotas até a capital"**: os selecionados na ordem da lista
  e, depois, os consultados fora dela, na ordem da primeira consulta (`rotasConsultados`, só na memória da página). **Saíram o bloco de
  rota do resultado do município e a coluna de rota da tabela do lote** (substitui o que a 0.8.0 e a 0.8.3 dizem sobre isso). Sem cache,
  como na 0.8.3. Teste: `rotas-no-painel.test.js`.
  **Candidato 0.8.4: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído** (o 0.8.3 foi preservado). Entrega em
  `dist-portatil/entrega-0.8.4/`; SHA-256 do zip `4863f379274fe6e79c428a536bc48f45ce5a8804cbdb9d643dec72d03f65ed5b`. `npm.cmd test` 656 de 656;
  `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado.

- **0.8.5 (23/12/2026, a pedido do usuário):** cada rota do painel diz o consumo: **"Não consumiu chamada"** (capital, sem coordenadas,
  configuração, chave, limite, cancelada antes do envio), **"Chamada contabilizada pelo app; não confirma cobrança do Google"** (sucesso ou
  erro respondido) ou **"Considerada consumida pelo app; o Google não confirmou o resultado"** (sem resposta). É o contador local, **nunca a
  cobrança do Google**, e não se chama "tokens". Na dúvida conta como consumida (inclusive cancelada na tela com o pedido em andamento: o
  servidor ainda pode enviá-lo). Coordenada inválida passou a ser barrada **antes** de contar. Contador, limites e "sem repetição" iguais.
  Teste: `rotas-consumo.test.js`.
  **Candidato 0.8.5: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído** (o 0.8.4 foi preservado). Entrega em
  `dist-portatil/entrega-0.8.5/`; SHA-256 do zip `a461eb734f3ca903d9922a676e3f24d6c99a8ea3a039b678447b042e2c602f09`. `npm.cmd test` 665 de 665;
  `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado.

- **0.8.6, ajuda do CAUC (23/12/2026, a pedido do usuário):** botão "O que significa?" no bloco do CAUC abre um balão animado (popover
  nativo, fechado até o clique) com explicação simples e exemplos (`ajudaDoCauc` em `public/app.js`). Diz que o selo OK só significa que a
  consulta funcionou e que a lista **ainda não marca as datas vencidas** (o conector calcula `validadeJaPassada`; a tela não mostra).
  Tela conferida com dados simulados (larga e estreita, claro e escuro, Enter, Tab, Esc, clique fora); movimento reduzido só forçando a
  regra CSS; a animação não foi vista em movimento. Teste: `ajuda-cauc-na-tela.test.js`.
  **Candidato 0.8.6: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído** (o 0.8.5 foi preservado). Entrega em
  `dist-portatil/entrega-0.8.6/`; SHA-256 do zip `aab5bcc661ce8cee4d294e8c511c8f704deca288bc8085854f4cf289479b38d6`. `npm.cmd test` 666 de 666;
  `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado.

- **Mensagens simples de falha (23/12/2026, a pedido do usuário; código posterior ao 0.8.6; estão no candidato 0.8.7):** fonte sem a
  informação mostra uma frase curta (`src/app/falhas-das-fontes.js`), uma vez por bloco quando vale para vários campos; o campo segue
  indisponível e sem valor. O motivo técnico fica em "Detalhes técnicos" (só no detalhado, recolhido). **Classificar só pelo tipo do erro
  ou por texto fixo dos conectores; na dúvida, "não foi possível identificar".**
- **Revisão no mesmo dia:** Siconfi sem a lista `items` é formato inesperado (antes virava lista vazia) e encerra a busca, como um erro
  HTTP; consulta e períodos iguais. Transferegov separa tempo, rede e erro não identificado; população do IBGE separa lista vazia de
  estrutura errada; arquivo da CAPAG/CAUC sem linhas é formato. **Suíte offline inteira: 673 de 673.** Sem `test:rede` e sem serviço
  real. Detalhes: `docs/app-web-visualizacao.md`.

- **Candidato 0.8.7 (23/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído** (o 0.8.6 foi
  preservado). Entrega em `dist-portatil/entrega-0.8.7/`; SHA-256 do zip `b8b05b7b10b432854d2bd9e0c4b7f1b175cf4d6070db7dd13d64f6cdfbba7835`.
  `npm.cmd test` 673 de 673; `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado. Tela
  conferida em servidor simulado (1280 e 375 px, claro e escuro); não vista no aplicativo instalado. Na validação, a frase do indicador A
  passou a nomear o indicador (o bloco do IBGE pode ter a população OK).

- **0.8.8 (23/12/2026, a pedido do usuário; substitui o 0.8.7, preservado):** testes da falha da lista de municípios acharam três
  defeitos, corrigidos: o lote respondia 500 sem a lista (agora 503 com frase simples, também na tela); resposta inválida da lista caía em
  "não foi possível identificar"; na tabela do lote a falha parcial não tinha explicação (agora escrita na célula). Teste:
  `lista-de-municipios-falha.test.js`. **Candidato 0.8.8: GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.** Entrega em
  `dist-portatil/entrega-0.8.8/`; SHA-256 do zip `e7ed23f37306dcebb267a0ae87c2b00f39800110e6acff8ec6218910ea8c14ce`. `npm.cmd test` 683 de
  683; `testar-pacote.js` 38 de 38 (Edge falso, fontes simuladas, Google desligado); `test:rede` não rodado.
- **Depois do 0.8.8 (23/12/2026): tooltip do município do lote com falha total agora tem frase fixa;** o erro bruto só em "Detalhes
  técnicos" (detalhado, recolhido). **Sem pacote:** o 0.8.8 não tem a correção; o próximo candidato precisa de número novo.

## Regras de trabalho

- **Código IBGE de 7 dígitos (texto) é o identificador municipal.**
- Cada dado guarda **fonte, data de coleta e período/referência** (e a URL de
  origem, quando houver).
- **Não inventar, estimar nem substituir campo ausente por zero.** Sem valor
  seguro: `indisponivel` com `motivo`, ou "pendente" com alternativa manual.
- **Não escolher em silêncio entre candidatos ambíguos** (linha, coluna ou
  bloco): retornar `indisponivel` com diagnóstico.
- **Não misturar CAPAG, Siconfi, CAUC e Transferegov.** Cada conector fica
  isolado em `src/connectors/<fonte>/`, sem importar os outros, e uma fonte
  nunca preenche lacunas de outra.
- **Uma etapa por vez.** Executar o exemplo correspondente e relatar
  exatamente o que foi e o que não foi executado. Não afirmar validação sem
  execução.
- No PowerShell, usar **`npm.cmd`** (não `npm`).
- Não suprimir alertas do npm, não usar `npm audit fix --force`, não usar
  `xlsx` de CDN.
- **Nunca versionar** `.env`, chaves, `node_modules/`, arquivos temporários nem
  `backups/` (backups antigos), nem **`dados/`** (conferências manuais do
  Transferegov e cópias de recuperação: podem conter informação comercial), nem
  **`preferencias/`** (seleção de municípios salva: pode revelar interesse comercial).
- **Google Maps (rotas): resultado só na tela.** Os termos do Google **proíbem guardar e exportar**
  distâncias: nunca pôr valor do Google em cache, histórico, `dados/`, JSON, logs, `localStorage`,
  resultado do lote nem Excel. **Nunca** criar chave, ligar o recurso ou fazer chamada real ao Google
  (nem testar cotas) sem autorização expressa e separada do usuário. A chave fica só no servidor,
  em `.env` (fora do Git), no cabeçalho `X-Goog-Api-Key`; nunca no navegador, em log ou URL.
  **Sem cache de resultado de rota, nem em memória** (decisão do usuário em 23/12/2026, 0.8.3): a memória no servidor (0.8.2) foi
  removida. **Não reintroduzir cache nem exceção sem confirmação jurídica.** O resultado vive só na página aberta, para exibição.
- **Backups:** ao concluir cada etapa, `backups/etapa-NN-nome/` (ou
  `backups/estado-...`), sem segredos (**nem `.env`**), sem `node_modules`, sem `.git`, **sem `dados/`**
  (nunca copiar registros manuais para backups do projeto), **sem `preferencias/`** e sem sobrescrever
  backups anteriores.

## Estado atual (validado só para Tauá, em 06/11/2026)

### IBGE — validado
Localidades e população estimada. Tauá-CE, população 65.035 (2026, SIDRA
6579, `variaveis/allxp`).

**Indicadores financeiros do IBGE — DOIS, distintos** (registrados em 07/11/2026;
detalhes em `docs/pendencias-indicadores-ibge.md`):
- **A. IMPLEMENTADO em 14/11/2026** (autorização expressa do usuário; commit `bc55696`, já
  enviado ao repositório privado). **A planilha do indicador A foi conferida visualmente no
  Excel pelo usuário em 14/11/2026** (4 colunas novas do Resumo e dados do indicador A em
  Detalhes; é confirmação do usuário, não conferência do assistente). Isso vale **só para a
  planilha do indicador A**: não registra como conferidos os arquivos de outras etapas.
  "Transferências correntes (Percentual em relação às receitas correntes
  brutas realizadas)", **CALCULADO** de dois componentes oficiais da API do IBGE para **2025**:
  `transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100`
  (pesquisa 21 "Finanças públicas", indicador 165612 ÷ indicador 28144; código municipal de
  **6 dígitos**; origem Siconfi/Finbra). Tauá 2025: R$ 412.518.643,81 ÷ R$ 478.576.619,30 =
  **86,2 %**. Conector `src/connectors/ibge/transferencias-correntes.js`. **A API não serve o
  percentual pronto para 2025** (o indicador 60048 do Panorama vai só até 2024), por isso o campo
  diz que é calculado. Sem componente, denominador ≤ 0, valor inválido ou município sem dado de
  2025: `indisponivel` com motivo, **nunca outro ano e nunca zero**. Aparece no bloco IBGE (4
  campos), na interface e no Excel (Resumo, Detalhes, Fontes e notas). Documento:
  `docs/indicador-a-transferencias-correntes.md`.
- **B. PENDENTE e independente:** "Percentual das receitas oriundas de fontes externas". **Sem
  campo nem coluna.** Investigação de 14/11/2026: não existe como indicador nas pesquisas da API
  do IBGE; a página atual chama o valor do A de "percentual de receitas externas" só no texto.
  Origem do rótulo antigo **não localizada em fonte primária**. **Não preencher com o valor do A** nem
  calcular a partir dele. **Investigação de 16/11/2026:** o rótulo aparece associado a **2015** e à
  citação do **BSPN 2015** só em **reprodução secundária** (não é evidência primária do Tesouro); a
  planilha oficial "Planilhas BSPN 2017 - Série 2013-2017" (recurso CKAN
  `b04f98b8-ca44-4652-a693-56c90dbcee30`, SHA-256
  `ae9b5380146fac00b030a7d916163ba6f66120a48cec6ffc643740cf1f0d84e8`)
  foi inspecionada e traz **só dados agregados por esfera**: sem o B, sem fórmula, sem memória de
  cálculo, sem linha de Tauá. As planilhas individualizadas do BSPN 2015 **não foram localizadas**. Para
  retomar: localizar "Indicadores Municipais – Parte 1 e 2" ou outra fonte primária com fórmula e dados
  municipais (`docs/pendencias-indicadores-ibge.md`). O arquivo baixado fica fora do projeto e dos backups.

### Siconfi — conferido para Tauá (2026, 2º quadrimestre)
- Despesa com pessoal: **38,02%** (sobre a RCL ajustada).
- `percentualDclSobreRcl` **calculado**: **cerca de -11,50%**. Fórmula:
  `DCL (item III) ÷ RCL (item IV) × 100`, com as linhas brutas do RGF
  Anexo 02, da **mesma coluna de período** ("Até o 2º Quadrimestre"). DCL
  -55.932.863,00; RCL 486.548.617,17. O sinal é preservado.
- `percentualDclSobreRclAjustada` **extraído** da linha oficial "% da DCL sobre
  a RCL AJUSTADA (III/VI)": **-12,30%**.
- **Os dois índices ficam sempre separados**, nunca se misturam nem se
  substituem. O mapeamento de período semestral (`S`) nunca foi confirmado.

### CAPAG — validado para Tauá
Classificação **B**, referência do arquivo **01/09/2026**, ano-base **2025**
(lido da descrição do recurso no CKAN). `npm audit` com 0 vulnerabilidades. O
**bloco A–D é o bloco documentado** pelos metadados oficiais (rótulos
conferidos um a um); o **bloco Y–AB aparece só no diagnóstico**, sem gerar
ambiguidade. Aba usada: "Prévia da CAPAG". O conector CAPAG não deve ser
alterado sem pedido.

### CAUC — consulta validada para Tauá
Dataset CKAN "CAUC", CSV dos municípios. Na fotografia testada (data da
pesquisa **06/11/2026**) havia **28 itens** (1.1 a 5.7): 27 com data de
validade e 1 "Desabilitado" (item 1.3). **Não foram exercitados** casos com
`!` (sem comprovação) nem requisitos com validade vencida. O conector não
conclui "regular/irregular". Os requisitos do CAUC **ficam separados das
ocorrências do Transferegov**. Os itens 4.3 e 5.8 constam da legenda do CSV,
mas não têm coluna.

**Frequência do dataset CAUC — informação a tratar com cuidado.** Conferido em
06/11/2026: a descrição do dataset no CKAN diz que os dados "são atualizados
todos os dias úteis"; o campo "Frequência de atualização" do CKAN é "Diária";
o PDF de metadados diz "Periodicidade: Diário". O campo "Data de início dos
dados" do CKAN traz "Posição da semana" (significado não confirmado). Alguém
relatou "semanal", mas isso **não foi encontrado nas fontes oficiais lidas**.
Portanto: **registrar sempre a `dataDaPesquisa` contida no CSV e a data de
atualização do recurso, e não prometer uma frequência sem qualificação.** Os
dados abertos não substituem o extrato diário do CAUC.

### Transferegov — registro manual e consulta sob demanda
Investigação das APIs abertas em `docs/etapa-06-transferegov.md`. Das 5 APIs
(discricionárias e legais, parcerias, especiais, fundo a fundo, TED), nenhuma
publica o histórico/ocorrências de irregularidade por município. Os campos de
ocorrências (quantidade, situação, datas) são **conferência manual**: desde a
etapa 5 da aplicação web uma pessoa registra o que conferiu (ver abaixo). **O
registro manual nunca é preenchido pela consulta automática (abaixo). O CAUC não preenche lacunas do
Transferegov.**

**Consulta do "Registro de Irregularidade" (18/12/2026, autorizada pelo usuário): IMPLEMENTADA** em
`src/connectors/transferegov-irregularidades/` (tela de acesso livre, não é API). Só no clique, num bloco separado do resultado de um
município; **não** vai para o lote, o Excel, o cache nem o disco, e **o registro manual não mudou**. Destinos exatos (`origem-oficial.js`):
`discricionarias.transferegov.sistema.gov.br` e `idp.transferegov.sistema.gov.br`, só https, redirecionamentos e formulários validados um a
um. **O servidor envia o `Referer` completo da página oficial anterior, porque o site exige** (o navegador envia o mesmo). Sem cookie do navegador da pessoa,
conta ou senha pessoal. **Exceção aceita pelo usuário em 18/12/2026, só para esta consulta pública:** cookies de sessão criados pelo
próprio site, só em memória, descartados ao fim de cada consulta e nunca reaproveitados, e o acesso genérico de convidado que já vem no
link público. **Cookies e `Referer` nunca vão para log, arquivo ou cache.** Os dois hosts também foram aceitos; não acrescentar destino,
cookie ou credencial sem novo pedido. **A tela às vezes ignora o filtro de município:** conferir
todas as linhas e repetir; nunca mostrar outra cidade. Limite de 30 s; só a 1ª página (15 registros), com `parcial` acima disso. "Data do
Registro" não é início da dívida; "Nenhum registro encontrado" nunca vira "regular". Conferido só em Sousa-PB (10 registros, 22,5 s e
20,1 s). Detalhes: `docs/etapa-06-transferegov.md`. **Está no candidato 0.4.0 (o 0.3.1 não tem).**

**Consulta integrada ao fluxo (21/12/2026, a pedido do usuário; substitui o "só no clique, fora do lote" acima):** roda junto com
"Consultar" (um município) e "Consultar selecionados" (lote); nunca ao abrir, buscar ou selecionar. **Uma consulta por vez no
aplicativo** (`src/app/irregularidades-fila.js`: pausa de 3 s, reaproveita `ok`/`parcial` por 15 min só em memória, para após 3
falhas seguidas); o lote **não espera** por ela. Resumo em `src/app/irregularidades-resumo.js` (datas dos eventos, nunca a "Data do
Registro"; sem registro **não** é "regular"). Continua fora do disco e da conferência manual. Não testada com o site real.
**No Excel (21/12/2026, a pedido do usuário; substitui o "não vai para o Excel" acima):** abas "Transferegov (consulta)" e "Transferegov
registros" mais 6 colunas no Resumo (9 abas no total), com a fotografia do lote na hora da exportação; parcial, indisponível e não
consultado saem escritos, contagem sem leitura segura fica vazia e há o aviso de que ausência de registros não comprova regularidade.
Exportar com o Transferegov pendente pergunta antes. Lista vazia com registros anunciados pelo site é falha.
**Mini mapa:** não planejado (retirado do roadmap em 23/12/2026).

**Candidato interno 0.5.0 (21/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.** Traz a
consulta do Transferegov integrada e no Excel, para o usuário validar. Entrega em `dist-portatil/entrega-0.5.0/`; substitui o 0.4.1.
**`npm.cmd test` 809 de 809** e **`testar-pacote.js` 40 de 40** (Edge falso, fontes simuladas, Transferegov simulado fora do ar, Google
desligado). Sem consulta real e sem conferir tela nem Excel aberto. O bloqueio do Kaspersky continua pendente.

**Candidato interno 0.4.0 (18/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA; NÃO instalado, NÃO distribuído.** Substitui
o 0.3.1, que **não deve ser pilotado**. Entrega em `dist-portatil/entrega-0.4.0/`. **O 0.4.0 foi substituído pelo 0.4.1 (abaixo).** **`npm.cmd test` 788 de 788** e **`testar-pacote.js` 37 de
37** (Edge falso, fontes simuladas, Google desligado). **Pendência para distribuir:** o Kaspersky bloqueou a instalação num teste em outro
computador (relato do usuário, 18/12/2026); é assunto da TI, sem desativar a proteção. Falta o piloto real. Detalhes:
`docs/kit-lgpd-produto.md` (Fase 8).

**Candidato interno 0.4.1 (18/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO instalado, NÃO distribuído.** Substitui o
0.4.0; só muda a leitura da Área de trabalho (`reg query`). Entrega em `dist-portatil/entrega-0.4.1/` (com `MENSAGEM-PARA-A-TI.txt`, **não
enviada**). Testes afetados: `instalador.test.js` 46 de 46 (na 1ª execução, 1 falha de `node.exe` bloqueado, `EBUSY`, que não se repetiu) e
`pacote-portatil.test.js` + `versao-na-tela.test.js` 21 de 21; `testar-pacote.js` 37 de 37. Suíte inteira não rodada. Limite novo: caminho com
caractere fora da página de código (850, 437 ou UTF-8) faz o instalador parar. O bloqueio do Kaspersky continua pendente.

### Aplicação web — v1 **local** (decisão do usuário em 06/11/2026)
Etapa 1 (esqueleto) implementada e executada para Tauá: servidor Node em
`src/app/` (`node:http`, sem dependências novas), só em **127.0.0.1**, página em
`src/app/public/`. `src/app/consolidar.js` chama os 4 conectores em paralelo e
devolve **blocos separados** (IBGE, Siconfi, CAPAG, CAUC, pendências), cada um
com status, fonte, referência e data de coleta. Detalhes: `docs/app-web-etapa-01.md`.
Plano das próximas etapas (as 2, 3, 4, 5 e 6 já foram feitas): 7
histórico e mais testes; 8 publicação (opcional, só com login e HTTPS). **Trilha própria, fora dessa numeração: os 2 indicadores
financeiros do IBGE (A e B)**, pendentes, sem ordem de início; só começam por
ordem do usuário e a refatoração de conector exige autorização expressa.
**Mini mapa: não planejado** (retirado do roadmap em 23/12/2026; ver as decisões no topo).
**Ideia para o fim do projeto, SEM escopo aprovado (usuário, 23/12/2026): consulta a registros públicos sobre corrupção, sanções,
decisões e informações sobre a gestão atual. Não implementar:** antes, o usuário define fontes, indicadores e apresentação. **Nunca
classificar município ou governo como corrupto** sem fonte e situação oficial claras; diferenciar investigação, acusação, decisão e sanção.
**Produto para venda (decisão do usuário em 28/11/2026): Modelo A, instalado no computador do cliente
(localhost), sem nuvem.** Uso interno agora, venda depois. O roteiro (aviso nos campos livres, login e perfis,
responsável vindo do login, retenção configurável, localizar/exportar dados de uma pessoa, anonimização,
"nenhuma telemetria", instalador e configuração por cliente) e o kit LGPD estão em `docs/kit-lgpd-produto.md`.
**Instalação independente em cada computador, sem servidor central (decisão do usuário em 28/11/2026):** dados,
histórico, exportações, lote/fila e o contador de 300/mês são **locais a cada instalação** (dez instalações podem
chegar a 3.000 consultas no mês pelo limite local); não há fila nem dados compartilhados pela empresa. Sem login, o
operador não é verificado; sem backup externo, falha, roubo ou perda do computador pode perder os dados (as cópias
locais de recuperação ficam no mesmo disco e não protegem contra isso). Cada empresa cliente usa **o próprio projeto e conta de faturamento do Google**, e
**todas as instalações dela usam a mesma chave da empresa**; o instalador **nunca** leva a chave de teste nem chave
nossa. **As cotas (100/dia e 100/min) são do projeto da empresa, compartilhadas por todos os computadores dela**, não
separadas por computador nem por chave; a **cota diária do projeto pode bloquear chamadas mesmo quando um computador
ainda tem saldo mensal**. **Intervalo de 7,5 s entre consultas em cada computador** (decisão do usuário; antes 3,2 s),
uma de cada vez (fila): premissa de **até 10 instalações ativas por empresa** no mesmo projeto = 8/min cada, 80/min no
projeto, com margem sob a cota de 100/min. **Não controla a cota diária compartilhada** (100/dia), que deve ser
acompanhada no Google Cloud (`docs/app-web-etapa-06.md`). A etapa 8 (publicação em servidor) não faz parte do plano atual.
**Desse roteiro, só as Fases 1 e 7 foram implementadas (28/11/2026), mais a versão inicial somente de leitura da Fase 5 (ver "Busca de
dados pessoais" abaixo):** aviso visível junto a cada campo de texto
livre da conferência manual (e nota no Excel), sem bloqueio e sem alterar registros já gravados; e "nenhuma
telemetria" formalizada em `tests/unitarios/sem-telemetria.test.js` (só IBGE, Tesouro e Google Routes sob demanda;
a página do aplicativo só fala com o servidor local). Isso vale para o **código do aplicativo**; o teste **não cobre o comportamento do processo
do navegador** (decisão do usuário em 02/12/2026: aceitar que o processo do Edge faça conexões externas; nunca afirmar que usar o aplicativo
não gera tráfego de rede). O resto não foi implementado. Cada fase só começa com autorização expressa, uma por vez.
**Alerta de CPF, e-mail e telefone (parte opcional da Fase 1, autorizado em 08/12/2026): IMPLEMENTADO; `manual-alerta-dados.test.js`
passou em 16/12/2026, tela não conferida.** Em `src/app/public/manual.js`, nos mesmos campos de texto livre: **só avisa** (nunca bloqueia,
apaga, corrige ou repete o trecho), só na tela e em memória (nada novo enviado, guardado ou registrado em log). Reconhece formato,
não nomes nem dados sensíveis. Detalhes e limites: `docs/kit-lgpd-produto.md` (Fase 1).
**Versão do aplicativo no rodapé (08/12/2026): IMPLEMENTADA; `versao-na-tela.test.js` passou em 16/12/2026, tela não conferida.** Nas duas
visualizações. Fonte única: `version` do `package.json`, lida por `src/app/versao.js`; o servidor escreve o número no HTML (sem rota
nem pedido a mais). Cada entrega instalável precisa de número novo (`docs/app-web-visualizacao.md`).
**Orientação do usuário (08/12/2026):** implementar as funcionalidades restantes e voltar à validação mais completa depois. Não rodar
testes sem pedido; manter os testes escritos marcados como **pendentes** e nunca dizer que passaram.
**Lista de exportações anteriores (14/12/2026, autorizada pelo usuário): IMPLEMENTADA; `exportacoes-lista-na-tela.test.js` passou em
16/12/2026, tela não conferida.** No painel do lote, recolhida: 20 mais recentes, quantas outras há e "Baixar", pelas duas rotas que já existiam
(`/api/exportacoes`); o conteúdo das planilhas não é aberto. Data e hora de **geração** nos dois modos (decisão do usuário); nome do
arquivo só no detalhado (também no aviso de 90 dias e na mensagem após exportar). Avisa que "Baixar" cria outra cópia; **destino do
download não verificado**. Sem excluir, renomear ou abrir pasta. Detalhes: `docs/app-web-etapa-04.md`.
**Fluxo do dia a dia na tela (16/12/2026, a pedido do usuário): IMPLEMENTADO; `fluxo-de-conferencia-na-tela.test.js` passou (15 de 15),
tela não conferida no navegador.** Botão "Consultar" na busca e nos selecionados (a consulta de sempre, sem digitar o código IBGE, uma por
vez); resumo da conferência manual dos selecionados e filtro "só os que precisam de conferência" (não conferidos, sem confirmação ou há mais
de 30 dias), que **só muda o que aparece** (lote, rotas e seleção salva seguem com todos; estado não lido nunca conta como não conferido);
atalho "Próximo a conferir" no editor; e aviso do navegador ao fechar ou recarregar com conferência digitada e não salva. Só
`src/app/public/`: nenhuma rota, gravação ou dado novo. Detalhes: `docs/app-web-etapa-05.md`.
**Revisão do fluxo completo (16/12/2026, a pedido do usuário): IMPLEMENTADA; `fluxo-de-uso-diario.test.js` passou (16 de 16), tela não
conferida no navegador.** Corrigido: a resposta de um salvamento de conferência que chegava depois de trocar de município era aplicada ao
formulário do outro (**a resposta só pode mexer na abertura do editor de onde saiu**). Novo, só em `src/app/public/`: escolha da parte a
consultar quando há mais de 30 selecionados (o limite do lote não mudou), pergunta antes de substituir ou fechar com lote não exportado,
botão "Conferência" nas linhas do lote e "Mostrar todas" nas exportações anteriores. Detalhes: `docs/app-web-etapa-03.md`, `-04.md` e `-05.md`.
**Candidato interno 0.3.0 (16/12/2026, a pedido do usuário): GERADO E TESTADO DE FORMA ISOLADA, NÃO INSTALADO.** Versão 0.3.0 em
`package.json` e `package-lock.json`; pacote em `dist-portatil/ConsultaPrefeituras-portatil-0.3.0-win-x64` (985 arquivos; manifesto conferido).
Com esse código: **`npm.cmd test` 741 de 741** (48 arquivos, execução única, inclui `env.test.js`) e **`testar-pacote.js` 37 de 37** (Edge
falso, fontes simuladas, Google desligado, pastas temporárias). **Não feito:** instalar, atualizar por cima da 0.2.0, abrir numa janela real
do Edge, conferir as telas, executar o `buscar-dados-pessoais.cmd` do pacote e consultar fontes reais. **O aplicativo instalado continua
0.2.0** e não tem o alerta, a versão no rodapé, a lista, o fluxo do dia a dia, a revisão do fluxo completo nem o token de sessão.
Detalhes: `docs/kit-lgpd-produto.md` (Fase 8).
**Instalar e abrir num clique (17/12/2026, a pedido do usuário): IMPLEMENTADO; NÃO executado contra o computador real.** `instalar-e-abrir.cmd`
(texto em `desktop/portatil/instalar-e-abrir.js`): confere o pacote e o Edge, chama o instalador de sempre e só abre o aplicativo se ele
terminar bem; se o manifesto instalado for idêntico, só abre, sem reinstalar. Entra nos **próximos** pacotes; para o candidato 0.3.0, que **não
foi regerado**, há `dist-portatil/instalar-e-abrir-0.3.0.cmd`, ao lado da pasta dele. Testes: `instalador.test.js` e `pacote-portatil.test.js`
(33; o `.cmd` roda no `cmd.exe` com `LOCALAPPDATA` falso e abertura falsa). Suíte inteira e `testar-pacote.js` não rodados depois disso.
**Versão interna 0.3.1 para várias máquinas (17/12/2026, a pedido do usuário): GERADA E TESTADA EM PASTAS TEMPORÁRIAS; NÃO instalada em
computador real e NÃO distribuída.** (O **0.3.0 foi instalado e validado pelo usuário** neste computador em 17/12/2026, por relato dele, inclusive
a recusa numa aba normal do Edge; os trechos acima que dizem "não instalado" são o registro de antes disso.) O `instalar-e-abrir.cmd` do pacote
passou a criar o atalho "Consulta de Prefeituras" (Área de trabalho e Menu Iniciar do usuário): o `.lnk` é escrito byte a byte pelo Node do
pacote (`desktop/portatil/atalho.js`), sem PowerShell, Windows Script Host, administrador ou dependência; só cria arquivo novo e nunca altera um
existente. **Falha fechada (exigência do usuário, 17/12/2026): se a instalação ou a criação de QUALQUER um dos dois atalhos falhar ou for
bloqueada, o `.cmd` mostra "PAROU" e NÃO abre o aplicativo**, sem tentar o outro local nem outro meio (a primeira versão do 0.3.1 abria assim
mesmo e foi reprovada). Não reintroduzir abertura após falha nem instruções para criar o atalho à mão ou abrir por outro caminho. **O atalho é o
último passo da instalação: se falhar, ela é desfeita** (nada instalado, ou a versão anterior de volta). **A Área de trabalho não é presumida:** é o
valor configurado no Windows (OneDrive, redirecionamento), lido só com `reg.exe query` do valor `Desktop` em `desktop/portatil/area-de-trabalho.js` (desde a 0.4.1; até a 0.4.0 era `reg export`, que
criava um arquivo temporário): resposta só em memória, sem arquivo; com acento, um segundo `reg query` lê a página de código (`OEMCP`); se não puder ser lido, o instalador para, **sem cair em `%USERPROFILE%\Desktop`**. Nos testes a consulta é sempre simulada (a real acharia a Área de trabalho de verdade). Entrega em `dist-portatil/entrega-0.3.1/`
(`.zip`, `.sha256`, `COMO-INSTALAR.txt`, `PARA-A-TI.txt`; fora do Git e dos backups). Com esse código: `instalador.test.js` + `pacote-portatil.test.js` **60 de 60**,
`testar-pacote.js` **37 de 37** e, sobre o `.zip`, **33 de 33** verificações em perfis fictícios (instalação nova, atualização por cima do 0.3.0,
atalho aberto pelo Windows e casos em que não pode abrir, com abertura falsa). A suíte inteira (753 de 753) rodou antes da correção de falha
fechada, **não depois**. **Não testados:** outro computador, bloqueio real de antivírus, OneDrive e perfis móveis. **Nenhuma ferramenta de
distribuição (Intune ou outra) foi escolhida ou configurada.** Detalhes: `docs/kit-lgpd-produto.md` (Fase 8).
**Busca de dados pessoais de uma pessoa (Kit LGPD, Fase 5, versão inicial somente de leitura, autorizada em 15/12/2026): IMPLEMENTADA; os 4
arquivos de teste desta etapa foram executados em 16/12/2026 e passaram (ver abaixo), assim como a suíte inteira no candidato 0.3.0; nada conferido em tela, e o `.cmd` não foi executado num pacote real.** Ferramenta **local de linha de comando**, sem rota HTTP nem tela:
`npm.cmd run dados-pessoais:buscar` no projeto e, no pacote e na pasta instalada, **`buscar-dados-pessoais.cmd`** (Node do próprio pacote, sem
`npm`). O termo (2 a 80 caracteres, sem diferenciar maiúsculas, acentos ou espaços repetidos) é pedido **no terminal e nunca aceito como
argumento**. Pesquisa **todas as revisões** do arquivo atual de conferências (responsável e textos livres, em categorias separadas) e grava
**só os campos que casaram + identificação mínima da revisão** num **JSON novo em `exportacoes/`** (nome único, nunca sobrescreve; caminho
completo no terminal). **O termo buscado NÃO é gravado em lugar nenhum** (decisão do usuário em 15/12/2026): nem no relatório (sem campo
próprio; sem achados, o resultado diz só "Nenhum resultado foi encontrado."), nem no nome, nem em log, nem em histórico de buscas (não
existe); só os valores dos campos que casaram podem, naturalmente, contê-lo. Teste dessa regra executado em 16/12/2026 (passou). **Cópias de recuperação, quarentena e planilhas NÃO são abertas**: só nomes e datas, marcados "não
pesquisado". **Sem login, não comprova a identidade de quem pede nem de quem opera a busca**; pode ter falsos positivos e negativos; resultado
vazio não prova ausência de dados; não cobre cópias externas; **não é resposta a titular nem parecer de conformidade jurídica**. Não altera,
move, apaga nem anonimiza nada (isso é a Fase 6); o relatório ainda é uma nova cópia de dados pessoais (os campos que casaram), sem exclusão automática. O aviso de
exportações antigas (`GET /api/exportacoes` e a tela) agora também identifica esses relatórios, só por nome e data. `gerar-pacote.js` e
`conferir-pacote.js` incluem o `.cmd` e o script (ambos estão no candidato 0.3.0). Código: `src/app/busca-dados-pessoais.js`,
`src/app/busca-dados-pessoais-cli.js`, `exemplos/buscar-dados-pessoais.js`, `desktop/portatil/buscar-dados-pessoais.js`. Detalhes e decisões
em aberto: `docs/kit-lgpd-produto.md` (Fase 5). **Testes executados em 16/12/2026, sem rede, dados fictícios:** `busca-dados-pessoais.test.js` (33 de 33), `exportacoes-antigas.test.js`
(10 de 10) e `pacote-portatil.test.js` (14 de 14, pacotes falsos em pasta temporária) numa execução única (57 de 57), e
`exportacoes-relatorios-na-tela.test.js` (7 de 7, DOM de mentira) em outra. **Não executados:** o `.cmd` num pacote real e a tela no
navegador.
**Downloads de CAPAG e CAUC só da origem oficial (01/12/2026, a pedido do usuário):** toda requisição desses dois
conectores passa por `origem-oficial.js` (um por conector): só `https`, host exato `www.tesourotransparente.gov.br`,
porta padrão, sem credenciais, caminho só da API `package_show` ou dos recursos do próprio dataset; redirecionamentos
com `redirect: 'manual'` e cada destino validado (máx. 3); fora da regra = `indisponivel`, sem requisição ao destino.
Testes em `tests/unitarios/origem-oficial-ckan.test.js`.
**IBGE, Localidades do Brasil 2022 e Siconfi só da origem oficial (01/12/2026, a pedido do usuário):** mesma regra, com um
`origem-oficial.js` por conector (sem importar outro): `servicodados.ibge.gov.br` só nos caminhos `/api/v1/localidades/`,
`/api/v3/agregados/6579/` e `/api/v1/pesquisas/21/`; `geoftp.ibge.gov.br` só no caminho exato do `Localidades_Brasil_shp.zip`
(2022); `apidatalake.tesouro.gov.br` só no caminho exato `/ords/siconfi/tt/rgf`. Redirecionamento manual, cada destino validado
antes da requisição seguinte, máx. 3 saltos; fora da regra = erro (indicador A: `indisponivel`; localidades: cópia antiga do cache,
se houver), sem requisição ao destino. Testes em `tests/unitarios/origem-oficial-ibge-siconfi.test.js`. **Não executado contra os
serviços reais:** se algum deles redirecionar de fato para fora da regra, a consulta falha (não se libera destino por suposição).
**Google Routes: URL exata e NENHUM redirecionamento (02/12/2026, a pedido do usuário):** `src/connectors/google-rotas/origem-oficial.js`
aceita só `https://routes.googleapis.com/directions/v2:computeRoutes` (https, host e caminho exatos, porta padrão, **sem query nem
fragmento**) e faz **uma única requisição por consulta** (`redirect: 'manual'`). **Qualquer resposta 3xx** (300 a 399, inclusive
304, 307, 308 e redirecionamento opaco) **encerra a consulta** com `indisponivel`, código `REDIRECIONAMENTO_RECUSADO` e motivo fixo:
**sem segunda requisição**, e o cabeçalho `Location` **nunca é lido, mostrado nem registrado**. A tentativa conta (a requisição saiu).
Assim **1 requisição = 1 consulta contada** pelo contador local (sem saltos extras na cota ou na cobrança do Google). **A chave
(`X-Goog-Api-Key`) só vai no cabeçalho da chamada inicial à URL oficial exata**: nunca em outro endereço, na URL, em erro ou em log.
Testes em `tests/unitarios/origem-oficial-google-rotas.test.js` (simulados, chave falsa). **Nenhuma chamada real ao Google foi feita.**
Contagem mensal, cotas e o intervalo de 7,5 s **não mudaram**. Os demais conectores só seguem redirecionamentos **validados**.
**Retenção local (Fase 4): decisões aprovadas pelo usuário em 28/11/2026; implementados só o aviso do bloqueio a 1.000
revisões (mensagem clara, código `LIMITE_DE_REVISOES`, bloqueio igual), o navegador não lembrar mais o último responsável
(a chave antiga `manualUltimoResponsavel.v1` é removida ao abrir) e o aviso de exportações com mais de 90 dias (só leitura de
nome e data via `GET /api/exportacoes`; sem rota nem botão para apagar), em 30/11/2026, e o aviso de arquivos em quarentena com
mais de 90 dias (só `readdir` dos nomes `*.corrompido-*` da pasta de dados, data lida do nome, via `GET /api/quarentena`; sem rota nem
botão para apagar, mover ou restaurar), em 01/12/2026; o resto NÃO** (`docs/kit-lgpd-produto.md`):
exportações e quarentena com aviso aos 90 dias e exclusão **só manual e confirmada** (nunca automática); cópias de recuperação:
50 mais recentes + 1 por dia dos últimos 30 dias (cerca de 80 arquivos); histórico sem poda nem compactação, com bloqueio a
1.000 revisões até decisão posterior; deixar de lembrar o nome do responsável no navegador; sem registro de exclusões nesta fase
(sem login não há como comprovar quem excluiu); **sem backup externo** (perda do computador = perda irreversível); **revisão
jurídica antes de implementar qualquer exclusão ou retenção automatizada**.
**Visualização simplificada ou detalhada na interface (02/12/2026, a pedido do usuário; só muda o que se vê, nada de consulta, API, Excel,
contador do Google, armazenamento ou regra de negócio):** a página **abre e recarrega sempre simplificada**, sem salvar a preferência em lugar
nenhum; o botão "Mostrar informações detalhadas" / "Voltar à visualização simplificada" só troca `data-visualizacao` no `<body>` e o CSS esconde
o que leva a classe `so-detalhado` (código IBGE, horários, URLs de origem, JSON bruto, diagnósticos técnicos, versão e histórico da conferência
manual, detalhe das cotas do Google). Município e UF, indicadores, estados (indisponível…), referência (ano/período), motivos, avisos e a
atribuição "Google Maps" ficam nos dois modos. Detalhes, áreas fora da alternância e como manter: `docs/app-web-visualizacao.md`. Testes em
`tests/unitarios/visualizacao-interface.test.js` (22, dados simulados) e conferência visual em computador e celular com servidor simulado.
**Caminhos locais configuráveis (etapa 1 do plano de instalação por usuário, 02/12/2026; só esta etapa foi implementada):** `src/app/caminhos.js`
resolve num só lugar `dados/`, `exportacoes/`, `cache/`, `preferencias/` (desde 03/12/2026) e o `.env`. Para cada um: variável explícita absoluta (`DADOS_DIR`, `EXPORT_DIR`,
`CACHE_DIR`, `PREFERENCIAS_DIR`, `ENV_FILE`) > `APP_DADOS` (raiz opcional: `<APP_DADOS>/dados`, `/exportacoes`, `/cache`, `/preferencias`, `/.env`) > padrão de sempre na pasta do
projeto. **Sem `APP_DADOS` nada muda.** `APP_DADOS` relativa é erro de configuração. O cache da lista de municípios também usa a pasta
configurada. O módulo só calcula caminhos (não cria, migra, copia nem apaga nada). As etapas 6 a 8 **não existem** (a 4 foi **concluída** em 03/12/2026; a **5a** foi implementada em 07/12/2026 e **não está concluída**, ver abaixo):
plano e decisões pendentes em `docs/kit-lgpd-produto.md` (Fase 8). Testes em `tests/unitarios/caminhos.test.js` (12).
**Protótipo do ciclo de vida (etapa 2 do plano, 02/12/2026), em `desktop/` e fora de `src/`:** janela dedicada do Edge + servidor de **teste**
com página falsa; **não** inicia o app real nem lê `.env`, `dados/` ou `exportacoes/`. Trava de instância única, temporários em `desktop/.tmp/`,
fechamento só declarado quando o processo aberto saiu e o perfil deixou de estar em uso (ver etapa 4; antes se consultavam os processos). **Rede:** o código do servidor de teste e da página falsa só usa `127.0.0.1`.
Na validação foram observadas **duas conexões TCP atribuídas ao processo do Microsoft Edge, para um IP na porta 443**; destino, protocolo,
conteúdo e causa **não foram determinados**. Como o protótipo iniciou o Edge, **não afirmar que eram independentes do lançamento**, nem que
dados do aplicativo foram enviados, nem que foi comprovado que nenhum foi, nem que a execução não usa rede. O usuário aceitou que o processo
do Edge faça conexões externas (02/12/2026). **Rodar `node desktop/lancador.js` abre uma janela real e pode gerar tráfego do Edge: só quando
o usuário pedir.** Testes em
`tests/unitarios/prototipo-desktop.test.js` (19, sem janela). Detalhes em `docs/kit-lgpd-produto.md` (Fase 8).
**Etapa 3 (02/12/2026): o servidor REAL dentro do protótipo, só com fontes SIMULADAS.** `node desktop/lancador.js` sobe `src/app/server.js`
sem alterar nada em `src/`, com `APP_DADOS` temporária, `ENV_FILE` inexistente, Google desligado e `desktop/simulacao/isolamento.js` carregado
por `--import`: `fetch` não simulado, rede fora do `127.0.0.1`, processos filhos e arquivos reais são **recusados** (falha fechada).
`--servidor-de-teste` mantém a página falsa da etapa 2. **Nunca rodar o ensaio sem o isolamento.** Dados são fictícios (município `2399999`);
não prova nada sobre os serviços reais. O processo do Edge não é coberto pelo bloqueio. Testes em `tests/unitarios/app-simulado.test.js`.
**Etapa 4 (02/12/2026): pacote portátil, CONCLUÍDA em 03/12/2026.** Gerado por `node desktop/portatil/gerar-pacote.js` com o Node
24.23.0 de `nodejs.org` (SHA-256 fixado) em `dist-portatil/` (fora do Git e dos backups). **O fechamento da janela é confirmado sem
PowerShell nem consulta de processos** (processo aberto saiu **e** `lockfile` do perfil temporário sumiu): o Windows recusou o PowerShell
(`spawn EPERM`, causa não confirmada; há Kaspersky gerenciado). **Não reintroduzir** PowerShell, `tasklist`, `taskkill` ou WMI no ciclo e
**não contornar** o antivírus. Teste do pacote: 31 de 31 com janela real encerrada pelo próprio teste e, em 02/12/2026, 31 de 31
com a janela fechada no X pelo usuário (saída colada por ele). **Seleção entre aberturas (03/12/2026, abaixo), verificada pelo usuário
com duas janelas reais** (`testar-pacote.js --janela-selecao`): 42 de 42 na saída colada por ele, e ele informa que o município
fictício apareceu em "Municípios selecionados" na 2ª janela (o assistente não viu as janelas). Só dados fictícios e fontes simuladas.
**Primeiro uso real do pacote, com as fontes oficiais (registrado em 07/12/2026):** executado pelo usuário, que relatou "TUDO deu
certo"; é declaração geral, sem valores por fonte nem itens do Excel informados (`docs/roteiro-primeiro-uso-real-pacote.md`).
**Continua não executado:** Ctrl+C e fechamento do console numa sessão real, outro computador ou antivírus. **`worker-f` 0.1.20** não traz o texto da licença: o pacote de teste leva em `licencas/` o texto MIT do ramo `main`
do repositório oficial (posterior à versão) e uma nota de proveniência (`desktop/portatil/licencas/`); **não é parecer jurídico** e
**confirmar a licença antes de distribuir comercialmente**.
Detalhes em `docs/kit-lgpd-produto.md` (Fase 8).
**Etapa 5a (07/12/2026): instalação por usuário, uso interno. IMPLEMENTADA, NÃO CONCLUÍDA.** `instalar.cmd` do pacote copia o programa para
`%LOCALAPPDATA%\Programs\ConsultaPrefeituras\atual` (`desktop/portatil/instalacao.js`): confere pelo manifesto, usa a mesma trava do
aplicativo, guarda a versão anterior e a restaura se falhar. **Nunca lê, copia, altera nem apaga `%LOCALAPPDATA%\ConsultaPrefeituras`**
(dados e exportações). Sem PowerShell, administrador, `.exe`/`.msi`, assinatura ou atualização automática; atalho e desinstalação
manuais. Versão do projeto **0.2.0** nessa etapa (0.3.0 desde 16/12/2026); cada entrega instalável precisa de número novo. Em 07/12/2026: **`npm.cmd test` 528 de 528**,
`testar-pacote.js` 31 de 31 (Edge falso, fontes simuladas, `LOCALAPPDATA` falso) e `instalar.cmd` só em pastas temporárias.
**Testes com rede (07/12/2026), duas execuções autorizadas; cada um dos 31 testes passou em uma delas** (não houve execução única
da suíte inteira). Na primeira, 25 de 26, com falso positivo em `rotas-google-servidor` (`330480`, a distância falsa, dentro do
código IBGE `3304805`), e parada. O **teste foi corrigido** (verificação campo a campo) e, na segunda, passaram os 18 restantes
(`rotas-google-servidor` 14/14, `transferencias-correntes`, `um-municipio`). Código-fonte sobre o commit `bc045ff` (não o pacote
nem a cópia instalada), Google só falso. **Instalação real neste computador, feita e relatada pelo usuário (registrada em 07/12/2026):**
instalação limpa, atalho criado à mão, abertura da versão 0.2.0 pelo atalho, seleção mantida, rotas desligadas e janela preta
fechada junto com o aplicativo (o assistente não viu as janelas). **Desinstalação à mão e reinstalação neste computador (relato do
usuário, registrado em 08/12/2026):** removidos só `Programs\ConsultaPrefeituras\atual` e o atalho; dados preservados; reinstalada a
0.2.0, atalho recriado e aberto, seleção mantida, rotas desligadas. Não testados: o procedimento do `LEIA-ME` (apagar a pasta do
programa inteira) e a preservação de `anterior-...`. **Verificações ADIADAS (decisão do usuário em 08/12/2026) até o produto ter
mais funcionalidades; a etapa continua NÃO concluída.** Pendentes e não testados: outro computador, atualização real por cima de
uma instalação existente (inclusive a de teste para 0.2.1; só em pastas temporárias), validação de bloqueio por antivírus e de
falha real durante a troca. O assistente não instala, desinstala nem abre o aplicativo sem pedido do usuário.
- `src/app/` só **orquestra**: não altera conectores e não mistura fontes.
- Servidor sempre em 127.0.0.1; entradas do usuário sempre validadas (código
  IBGE de 7 dígitos, busca até 60 caracteres, UF, limite numérico), nunca URL;
  texto de fontes, da seleção salva e do `localStorage` sempre com `textContent`; exportações do
  usuário, o cache (`cache/`) e as preferências (`preferencias/`) ficam fora do Git.
- **Seleção de municípios salva no computador (03/12/2026, opção A aprovada pelo usuário):** `<preferências>/selecao-municipios.json`
  (no pacote: `%LOCALAPPDATA%\ConsultaPrefeituras\preferencias\`), independente de `dados/` e `exportacoes/`, com **só** a versão do
  formato e a lista (`codigoIbge`, `nome`, `uf`, `ufNome`; até 100): **nunca** resultados, responsáveis ou rotas do Google. Código em
  `src/app/selecao-armazenamento.js`; rota `GET`/`PUT /api/selecao`. **A tela não grava nada no `localStorage`.** Ausente = seleção vazia;
  "remover todos" grava lista vazia; a tela carrega antes de permitir mudanças; gravação em série e atômica; falha = aviso, original
  preservado e seleção da sessão mantida; JSON corrompido vai para quarentena sem sobrescrever cópias; **versão desconhecida fica intacta e
  bloqueada**; Brasília e Fernando de Noronha são recusados. A chave antiga do navegador é migrada uma única vez (só quando ainda não há
  arquivo) e removida só depois da gravação confirmada; no pacote, o perfil do Edge é temporário, então não há migração. Limitações: com duas
  abas vale a última gravação; mudança no instante de fechar a janela pode se perder; sem backup; a quarentena da seleção não entra no aviso
  de 90 dias. Testes: `tests/unitarios/selecao-*.test.js`. Documento: `docs/app-web-etapa-02.md` (Revisão 2).
- **Etapa 2 (busca e seleção) implementada e validada na interface em
  06/11/2026:** `src/app/municipios.js` guarda a lista do IBGE (5.571
  registros, `listarMunicipios()` sem alteração) em cache de memória e arquivo
  (`cache/municipios.json`, validade de 7 dias, cópia antiga marcada como
  desatualizada se o IBGE falhar). A seleção (até 100) persiste (desde 03/12/2026
  num arquivo local; antes, no navegador) e **não dispara consultas**. Detalhes: `docs/app-web-etapa-02.md`.
- **Unidades sem prefeitura** (decisão do usuário): **Brasília (5300108)** e
  **Fernando de Noronha (2605459)** aparecem na busca com a etiqueta "Sem
  prefeitura" e não podem ser selecionadas; ficam numa lista fixa
  (`SEM_PREFEITURA`), nunca deduzida. São 5.569 municípios selecionáveis, inclusive
  Boa Esperança do Norte (MT), mesmo que o CAPAG ainda não o tenha.

- **Etapa 3 (lote com progresso e cache) implementada e validada em 07/11/2026**
  (`docs/app-web-etapa-03.md`). A refatoração dos conectores CAPAG e CAUC foi
  **autorizada explicitamente**: ganharam `carregarContextoCapag()` /
  `carregarContextoCauc()` e aceitam `{ contexto }`; **sem contexto o comportamento
  é idêntico** (saída de Tauá comparada antes/depois). Cache **só em memória**
  (`src/app/cache-fontes.js`): revalida os metadados no CKAN a cada 15 min,
  reaproveita enquanto id e data do recurso não mudam, teto de 24 h, 3 tentativas
  (1 s e 3 s) e falha guardada por 30 s; contexto congelado. Lote
  (`src/app/lote.js`): máx. 30 municípios, 2 por vez, 300 ms entre inícios, um lote
  por vez, cancelável, fonte e município isolados; só roda quando o usuário clica.
  POST só em `/api/lotes` com `Content-Type: application/json` e `Origin` local.
  **Não gravar nem consultar dados de todos os municípios automaticamente.**
- **Etapa 4 (exportação para Excel) implementada e validada em 07/11/2026**
  (`docs/app-web-etapa-04.md`). Dependência **aprovada e fixa**: `write-excel-file`
  4.1.1 (1 pacote novo, `npm audit` 0; não atualizar sem testar). `src/app/exportar-excel.js`
  monta as abas (6 na etapa 4; **7 desde a etapa 5**: Resumo, Detalhes, CAUC itens,
  Transferegov (manual), Transferegov ocorrências, Rotas (pendente), Fontes e notas)
  **sem misturar fontes**: cada fonte com seu status, referência,
  coleta, URL e motivo; valor ausente = **célula vazia** (nunca 0); o Transferegov sai
  com a conferência manual registrada (ou "não conferido" e vazio) e as rotas saem
  **pendentes e vazias** (o CAUC não preenche o Transferegov).
  Todo texto é gravado como **texto** (nunca `Formula`) e texto de fonte externa que
  comece com `= + - @` TAB ou CR ganha apóstrofo. Arquivos em **`exportacoes/`**
  (`*.xlsx` também ignorado pelo Git), criados em modo exclusivo: **nunca
  sobrescrever nem apagar**. Exporta só de lote terminado. Não foi aberto no Excel
  de verdade: o usuário deve conferir.
- **Etapa 5 (conferência manual do Transferegov) implementada e validada em 07/11/2026**
  (`docs/app-web-etapa-05.md`); **commit só após aprovação do usuário**. Código em
  `src/app/manual-modelo.js` (validação, pura), `manual-armazenamento.js` (arquivo local,
  atômico, versões, cópias), `manual-servico.js` (regras da API) e
  `src/app/public/manual.js`. Quatro estados: **não conferido** (padrão = ausência de
  registro; **nunca** vira "sem irregularidade"), conferido sem ocorrência (quantidade 0
  só por confirmação explícita; exige fonte, data e responsável), conferido com ocorrência
  e não foi possível confirmar (sem quantidade). "Retirar" volta a não conferido e
  preserva o histórico. Registros com **mais de 30 dias** só ganham **aviso visual**: não
  altera o estado nem presume regularidade/irregularidade. Responsável **autodeclarado**
  (sem login). Dados em **`dados/transferegov-manual.json`** (`DADOS_DIR` nos testes) e
  cópias em `dados/copias/`: **fora do Git e dos backups de código**. **Não há backup externo**
  (decisão do usuário de 28/11/2026; até então se pedia uma cópia separada): dados e cópias ficam só
  neste computador, e falha, roubo ou perda do equipamento pode causar a perda dos dados da
  instalação (as cópias locais não protegem contra isso). O hash SHA-256 do arquivo é só
  **verificação de corrupção acidental, não proteção contra adulteração**. Arquivo
  inválido nunca é sobrescrito (quarentena, restauração da cópia válida ou bloqueio 503;
  a exportação falha em vez de mostrar "não conferido" por engano). Conflito de versão =
  409. `PUT` só em `/api/transferegov-manual/:codigo`. Excel agora com **7 abas** ("Transferegov
  (manual)" 1 linha por município + "Transferegov ocorrências"). **Não consulta o
  Transferegov; o CAUC não preenche esses dados; nenhum conector foi alterado e nenhuma
  dependência foi instalada.** Não foi aberto no Excel real: o usuário deve conferir.
- **Etapa 6 (rotas até a capital pelo Google, só na tela) implementada em 09/11/2026**
  (`docs/app-web-etapa-06.md`); **commit só após aprovação do usuário**; **DESLIGADA por padrão e
  nenhuma chamada real ao Google foi feita** (validada com "Google falso"). **Só liga** depois
  que o usuário confirmar, no Google Cloud, a cota diária de **100**, a de **100 por minuto** (atualizadas em
  28/11/2026; antes 60 e 20; valem para o projeto inteiro, enquanto o limite de 300/mês é de cada computador), a
  franquia disponível (compartilhada entre projetos da mesma conta de faturamento) e a conta de
  faturamento; **se não der para confirmar as cotas, parar antes de qualquer chamada real e avisar**.
  Regras: limite do app de **300 consultas por mês, no horário do Pacífico**, contadas e gravadas
  **antes** de cada chamada, **sem tentativas automáticas**, persistente
  (`dados/rotas-google-contador.json`); o contador só é criado em zero na configuração inicial,
  **com o recurso desligado** (`npm.cmd run rotas:iniciar-contador`); depois de ligado, contador
  ausente/inválido/sem cópia válida **bloqueia** (nunca zera sozinho); lote maior que o saldo é
  recusado por inteiro. Cota do Google **não substitui** o limite local e vice-versa; orçamento/alerta
  **não bloqueiam** cobrança. Consulta com `TRAFFIC_UNAWARE` explícito e máscara
  `routes.distanceMeters` (preço Essentials, US$ 5 por 1.000; 30 consultas fora da franquia = US$ 0,15;
  10.000 gratuitas/mês). Pontos: sede e capital do IBGE (Localidades do Brasil 2022), **sempre por
  código IBGE** (`src/connectors/localidades-ibge/`, leitor próprio de zip/shp/dbf, Node 18); o ponto é a
  sede da localidade, **não necessariamente o endereço da prefeitura**. Atribuição "Google Maps"
  (texto, `translate="no"`), sem mapa. A aba "Rotas" do Excel não tem valor do Google. `.env.example`
  traz o modelo (sem valores). Nenhuma dependência instalada.
  **Estado em 28/11/2026 (o texto acima é o histórico da etapa):** uma chamada real autorizada foi feita
  em 14/11/2026 (Tauá → Fortaleza, 343,5 km; contador 1 de 300 em 2026-11). O `.env` **local** está com
  `GOOGLE_ROTAS_ATIVO=sim` desde 17/11/2026, e em 28/11/2026 o usuário pediu para mantê-lo ligado para os
  testes internos ("não tem problema se gastar"). O assistente **continua sem fazer chamadas reais por conta
  própria**: quem consulta é o usuário, pela tela. O `.env.example` segue `nao` (instalação nova começa desligada).
  **Limites por cliente no `.env` (Fase 9 reduzida, decisões do usuário em 15/12/2026): IMPLEMENTADO; `rotas-configuracao.test.js` passou
  em 16/12/2026 (`env.test.js` passou na suíte completa da mesma data), tela não conferida.** `src/app/rotas-configuracao.js`, pelo mecanismo existente do `.env` (`env.js` ganhou 4 chaves):
  `GOOGLE_ROTAS_LIMITE_MENSAL` (1 a 300, padrão 300; **local a cada computador, nunca passa de 300, não limita o total da empresa**),
  `GOOGLE_ROTAS_INSTALACOES_ATIVAS` (1 a 100, padrão 10) e `GOOGLE_ROTAS_COTA_POR_MINUTO` (1 a 10.000, padrão 100), ambos **valores
  informados, não verificados nem controlados**, e `GOOGLE_ROTAS_COTA_DIARIA_INFORMADA` (padrão 100, **só para exibição**). O **intervalo
  não é configurável diretamente**: `60 × instalações ÷ (0,8 × cota por minuto)`, **piso de 7,5 s** (teto de 10 min, proteção
  acrescentada). A cota diária é compartilhada pelo projeto e o aplicativo não vê o uso dos outros computadores. **Ausência de configuração
  = padrões de sempre; valor inválido NÃO cai no padrão**: bloqueia as rotas (`CONFIGURACAO_INVALIDA`) antes de ler o contador e antes de
  qualquer chamada, sem consumir nada. Na visualização detalhada aparece o bloco de parâmetros ativos; o aviso de configuração inválida
  fica nos dois modos. Contar antes, sem tentativas automáticas, resultado só na tela e a chave só no servidor **não mudaram**; nenhuma
  chamada real ao Google; `.env` real não lido. Detalhes: `docs/app-web-etapa-06.md`, `docs/kit-lgpd-produto.md` (Fase 9).
- **Registros (console) do servidor só com mensagens fixas (15/12/2026, parte "log" do endurecimento): IMPLEMENTADO;
  `registros-sem-mensagem-bruta.test.js` passou em 16/12/2026.** `server.js`, `lote.js` e `municipios.js` não registram mais `erro.message`, o aviso nem o motivo dos
  dados manuais (traziam caminho, nome de arquivo, código de município ou trecho do conteúdo): texto fixo + o **código técnico** do erro
  (ex.: `EACCES`) só se tiver formato de código (`src/app/registro-seguro.js`). **Nunca registrar** conteúdo de consultas, respostas de
  fontes, nomes de arquivos ou dados digitados. Respostas da API, avisos e motivos da tela e o fluxo **não mudaram**. Não cobre `desktop/`,
  `exemplos/` nem a saída do próprio Node numa exceção não tratada. Detalhes: `docs/kit-lgpd-produto.md` (Fase 8, etapa 7).
- **Encerramento ordenado do servidor (15/12/2026, parte "encerramento" do endurecimento): IMPLEMENTADO; testes executados em 15/12/2026
  nos 5 arquivos abaixo (102 de 102 na última execução única, Edge falso) e, em 16/12/2026, na suíte completa e no teste isolado do
  candidato 0.3.0; a janela real NÃO foi validada.** Executados em 15/12: `encerramento-ordenado.test.js`, `instalador.test.js`, `prototipo-desktop.test.js`,
  `pacote-portatil.test.js` (pacotes falsos em pasta temporária; Node falso) e `app-simulado.test.js` (os dois últimos sobem o código do
  servidor sob isolamento, fontes simuladas e pastas temporárias). Ao fechar a janela (o iniciador fecha o pipe de entrada do
  servidor), o servidor **para de aceitar pedidos** (503 numa conexão já aberta), **deixa os pedidos e consultas em andamento terminarem
  (até 10 s; o lote em andamento é cancelado, sem município novo)** e sai: código **0** (tudo terminou), **3** (prazo esgotado, operações
  interrompidas) ou **4** (limite máximo de 13 s da corda de vida). Código novo em `src/app/encerramento.js` (sem importações, sem
  `console.*`); só o `http.Server` do próprio aplicativo é fechado; **os registros com mensagens fixas não foram alterados**. O iniciador
  (`criarFechamentoDoServidor`, `desktop/ciclo.js`) espera até 15 s a saída por conta própria e só então encerra (`kill()`) **o processo que
  ele abriu**; sem PowerShell, WMI, `tasklist` nem outro executável. **Se o encerramento do servidor não for confirmado:** "NÃO CONFIRMADO"
  no registro, código 6, **a pasta temporária não é apagada** (como já valia com o perfil do Edge em uso) e **a trava de instância única
  é MANTIDA enquanto o iniciador espera a saída do servidor (até 60 s; um 2º Ctrl+C desiste)**: a segunda instância e o instalador (mesma
  trava) seguem recusados. **Depois que o iniciador termina (a trava dele some com o processo), vale a TRAVA DO PRÓPRIO SERVIDOR:** o
  processo do servidor segura um *named pipe* próprio (`<trava do app>-servidor`, via `desktop/portatil/corda-de-vida.js`, fora de
  `src/`) enquanto viver; o Windows o solta quando ele morre, até à força. O **iniciador** (código 7, antes de criar qualquer coisa) e o
  **instalador** conferem essa trava e **recusam** abrir/instalar com um servidor antigo vivo; um servidor novo com a trava ocupada
  não inicia. Sem serviço do Windows, sem arquivo, sem rede. Só vale para servidor iniciado pelo iniciador do pacote (que passa o nome
  pela variável `TRAVA_DO_SERVIDOR`); o aviso manda fechar o `node.exe` aberto pelo aplicativo. (A primeira versão soltava a trava na
  hora; corrigido em 15/12/2026 a pedido do usuário.) Sem o evento de encerramento (`npm run web`, servidor de teste do protótipo) nada mudou. Entra no candidato 0.3.0; o instalado (0.2.0) não tem.
  Detalhes e limites: `docs/kit-lgpd-produto.md` (Fase 8, etapa 7).
- **Token de sessão por execução (16/12/2026, parte "token" do endurecimento): IMPLEMENTADO e revisado; em 16/12/2026 passaram os 2
  arquivos de teste dele (26 de 26) e, em outra execução, os 16 arquivos existentes que cobrem `server.js`, `ciclo.js` e `lancar.js`
  (245 de 245), sem rede externa; depois passaram a suíte completa e o teste isolado do candidato 0.3.0. Janela real NÃO validada.** Só vale no
  **pacote**: o iniciador (`desktop/portatil/lancar.js`) sorteia um código de entrada, entrega-o ao servidor pela variável
  `CODIGO_DE_ENTRADA_DO_APP` (apagada ao ser lida) e abre o Edge em `/entrar?c=<código>`. O código vale **uma vez e por 120 s a partir da
  subida do servidor** e vira um cookie `HttpOnly`, `SameSite=Strict`, com outro valor (válido enquanto o processo do servidor durar); sem o
  cookie, **todo pedido** (página, scripts, `/api`) recebe **401** antes de qualquer leitura, gravação ou consulta (**rota nova entra depois
  de `sessao.tratar` em `server.js`, nunca antes**). Variável inválida = o servidor não inicia. **`npm run web` e os ensaios não mudam** (sem
  a variável, nada é exigido). O código **nunca** vai para o registro do iniciador (`servidor.url` continua sem ele; erro ao abrir o Edge não
  é repassado). **Não é login** e não protege contra programa rodando como o mesmo usuário do Windows. Código: `src/app/sessao-local.js`;
  testes: `sessao-local.test.js` e `sessao-local-integracao.test.js`. `testar-pacote.js` passou no candidato 0.3.0, com Edge falso (o
  `pacote-portatil.test.js` não o executa). O instalado (0.2.0) não tem isso. Detalhes: `docs/kit-lgpd-produto.md` (Fase 8, etapa 7).
- A referência do dado **varia por município** (ex.: o período do Siconfi; um
  município pode estar no 3º quadrimestre de 2025 e outro no 2º de 2026); cada
  campo mostra a sua, nunca uma data única para o lote.
- Testes: `npm.cmd test` (unitários, sem rede, `node:test`; 303 em 14/11/2026) e
  `npm.cmd run test:rede` (**com rede**, poucos municípios; 30 em 14/11/2026; rodar só
  quando necessário; **nenhum teste chama o Google**: o servidor roda com um pré-carregamento
  que troca o `fetch` por um "Google falso"). Testes que gravam conferências usam `DADOS_DIR` temporário: nunca
  a `dados/` real. Importar `src/app/server.js` num teste **inicia o servidor**:
  não faça isso.

### Não implementado
Exportar rotas para o Excel
(**proibido pelos termos do Google**), OSRM/OpenRouteService (descartados nesta etapa), banco de
dados, agendador, edição em massa/importação de conferências manuais e login (o responsável é
autodeclarado). **Não verificados:** resposta real do Google, SKU efetivamente cobrado, nome
exato e bloqueio das cotas no console.

## Como rodar

```
npm.cmd install
node exemplos/consultar-municipio.js 2313302
node exemplos/consultar-indicadores-fiscais.js 2313302
node exemplos/consultar-capag.js 2313302
node exemplos/consultar-cauc.js 2313302
npm.cmd run web         # aplicação local em http://127.0.0.1:3000
npm.cmd run rotas:iniciar-contador   # configuração inicial do contador de rotas (recurso desligado)
npm.cmd run dados-pessoais:buscar    # busca de dados pessoais nas conferências (só leitura; termo pedido no terminal)
npm.cmd test            # testes unitários (sem rede)
```
