# Interface web: visualização simplificada e detalhada

## Status: implementada em 02/12/2026 (pedido do usuário). **Só muda o que se vê na tela.**

Não altera consultas, resultados, dados da API, conteúdo do Excel, contadores do Google, armazenamento nem regras de negócio.

## Comportamento

- **A página abre e recarrega sempre no modo simplificado.** O modo **não é salvo** em lugar nenhum (nem `localStorage`, `sessionStorage`,
  cookie ou IndexedDB): ele vive só no atributo `data-visualizacao` do `<body>`, que já nasce `simplificada` no HTML.
- **Botão** na barra fixa no topo (`#alternar-visualizacao`), com rótulo que diz a ação:
  - modo simplificado: **"Mostrar informações detalhadas"**;
  - modo detalhado: **"Voltar à visualização simplificada"**.
  Ao lado, uma área `role="status"` anuncia o modo (leitores de tela). No celular a barra fica compacta (só o botão); o texto continua
  no HTML, fora da vista, e é anunciado ao alternar.
- **Como funciona:** o botão só troca o atributo; o CSS esconde os elementos marcados com `.so-detalhado` no modo simplificado
  (`.so-simplificado` aparece só nele). **Nada é redesenhado nem consultado de novo**, e todas as áreas mudam juntas (busca, selecionados,
  lote, detalhe, conferência manual e rotas). Sem o atributo, tudo aparece.

## O que muda em cada área

Ficam **visíveis nos dois modos**: município e UF, indicadores com valor, **estados** (ok, parcial, indisponível, pendente, não conferido…),
**motivos**, **referência (ano/período)**, avisos, botões e campos de entrada.

| Área | Oculto só no simplificado |
|---|---|
| Subtítulo | "e data de coleta" |
| Busca e selecionados | chip do código IBGE; texto técnico da lista do IBGE (totais, coleta, origem do cache). O aviso de **lista desatualizada** fica visível |
| Lote | chip do código; "Terminou em <horário>"; "Arquivos nacionais em cache (coletado em, baixado N vezes…)"; "N exportações, nenhuma com mais de 90 dias"; nome do arquivo na lista "Exportações anteriores", no aviso de exportações com mais de 90 dias e na mensagem após exportar (14/12/2026; a data e a hora de geração da lista ficam nos dois modos) |
| Detalhe do município | "Código IBGE · consulta feita em <horário>"; linhas "Fonte:" e "Coletado em:"; link "abrir origem"; numerador e denominador do indicador A; "Detalhes" (fórmula, método, código de 6 dígitos, recurso, SIAFI…); "Dados brutos do conector (JSON)" |
| Conferência manual | código no título do painel; "· versão N"; "(registrado em <horário>)"; "(versão N)" na mensagem de salvo; **Histórico** das revisões; "N arquivos em quarentena, nenhum com mais de 90 dias"; nome de cada arquivo no aviso de quarentena com mais de 90 dias (14/12/2026; origem, data e idade ficam nos dois modos) |
| Seleção de municípios | nome e caminho do arquivo nos avisos da seleção salva (arquivo inválido guardado à parte, versão desconhecida, arquivo ilegível, falha ao gravar) (15/12/2026): na simplificada a explicação fica, com "Ele foi guardado à parte, para análise" no lugar do nome, e a detalhada mostra a mensagem completa |
| Rotas | chip do código; "Consultado em <horário>"; "(horário do Pacífico)"; detalhe das cotas do Google por dia e por minuto; **bloco "Parâmetros das rotas neste computador"** (15/12/2026: limite local, valores informados, intervalo calculado e cota diária só para exibição; o aviso de configuração inválida, com a variável e a regra, fica nos dois modos) |

**Decisões que podem ser revistas** (estão nas listas acima): "Fonte:" e os componentes numerador/denominador do indicador A ficam só no
detalhado; o histórico da conferência manual também. A **tabela de itens do CAUC** (dentro de "Ver os N itens") fica nos dois modos, porque é
dado de decisão.

**Nunca ocultados:** avisos (inclusive o do arquivo nacional em cache, que no simplificado sai de "Detalhes" e aparece como aviso), motivos,
badges de estado, valores, referência, campos e botões de entrada, avisos de armazenamento e de dados pessoais, o aviso de quarentena
e de exportações antigas (quando há arquivos com mais de 90 dias), conflitos de versão, erros, os avisos e os links dos termos do Google e a
**atribuição "Google Maps"** (exigida pelos termos).

**Avisos da seleção salva (15/12/2026; teste executado em 16/12/2026 e aprovado, tela não conferida):** o servidor continua mandando a mensagem completa
(com `preferencias\selecao-municipios…json`). A página guarda os dois textos e deixa o completo só na detalhada (`so-detalhado`); o da
simplificada (`so-simplificado`) é o mesmo sem o nome nem o caminho, trocando "Ele foi guardado como <caminho>" por "Ele foi guardado à
parte, para análise,". O código de erro (por exemplo EACCES) fica nos dois. Aviso sem nome de arquivo continua um texto só. Só
apresentação: o servidor, a quarentena e a recuperação do arquivo não mudaram. Teste: `tests/unitarios/selecao-aviso-nome-do-arquivo.test.js`.

**Horário que fica nos dois modos (decisão do usuário em 14/12/2026):** na lista "Exportações anteriores", a data e a hora são as da
**geração do arquivo** e identificam a exportação; não são o horário de uma consulta municipal, por isso não levam `so-detalhado`. Detalhes em
`docs/app-web-etapa-04.md`.

## Versão do aplicativo no rodapé (08/12/2026; `versao-na-tela.test.js` passou em 16/12/2026, tela não conferida)

- O rodapé mostra **"Versão X.Y.Z"** nas duas visualizações. Não traz código de município nem horário.
- **Fonte única:** o campo `version` do `package.json` (no pacote, o `app/package.json`, preenchido com o mesmo número). A leitura fica em
  `src/app/versao.js`, usada pela página e pela aba de notas do Excel.
- **Sem pedido a mais:** o servidor escreve o número no próprio HTML, no marcador `<!--versao-do-app-->`. Não há rota nova.
- Arquivo ausente ou número fora do formato: nada é mostrado.
- **Limite:** o número só muda quando alguém o altera no `package.json`. O código-fonte com mudanças ainda não empacotadas mostra o mesmo
  número do último pacote. O pacote instalado 0.2.0 não mostra a versão.
- Testes: `tests/unitarios/versao-na-tela.test.js`.

## Fora da alternância (por decisão ou por limite)

- **Consulta por código IBGE** (campo de entrada e o atalho "Tauá-CE (2313302)"): é entrada de dados, fica nos dois modos.
- **Nomes acessíveis e dicas (`aria-label`, `title`)** de botões e chips continuam trazendo o código (para distinguir municípios de mesmo nome e
  para leitores de tela); só o que aparece na tela muda.
- **Mensagens transitórias** de estado e de erro e o texto da caixa de confirmação das rotas (`confirm` do navegador) não mudam de modo.
  Exceção desde 14/12/2026: a mensagem após exportar mostra o nome do arquivo só no detalhado.
- **Excel e respostas da API:** inalterados, em qualquer modo.

## Como manter

Elemento novo com dado técnico (código IBGE, horário, URL de origem, JSON, diagnóstico) leva a classe `so-detalhado`. **Nunca** em aviso,
motivo, estado, valor, referência, campo de entrada ou na atribuição do Google: o teste `visualizacao-interface.test.js` tem uma lista fixa
dos elementos ocultáveis e falha se algo previsto (ou proibido) mudar. A alternância em si não criou URL nova nem arquivo servido e não
alterou o servidor (a versão no rodapé, acima, é outra mudança e passa pelo servidor).

## Testes (02/12/2026)

- `tests/unitarios/visualizacao-interface.test.js` (22 testes, **dados simulados, sem rede, sem servidor e sem Google**): roda os scripts
  **reais** da página (`index.html`, `manual.js`, `rotas.js`, `app.js`) num DOM de mentira (`tests/unitarios/suporte-dom.js`, só do que os
  scripts usam): modo inicial simplificado e recarga, botão nos dois sentidos, nada gravado no navegador, visibilidade dos dados técnicos
  por área (resultado, indisponíveis, busca, lote, detalhe, conferência manual, rotas), CSS (regras do modo e layout de celular),
  acessibilidade do botão e a lista fixa dos elementos ocultáveis. Verificado também quebrando a interface de propósito (7 mutações, todas
  detectadas).
- **Conferência visual** em largura de computador (1280 px) e de celular (375 px) num servidor simulado fora do projeto, só com dados
  fictícios: simplificado e detalhado, recarga volta ao simplificado, sem rolagem horizontal da página, sem erros no console, e
  medição no navegador real (56 de 56 elementos técnicos ocultos no simplificado e 0 de 56 no detalhado; atribuição do Google sempre visível).
  Não foi usado o servidor do projeto nem dado real.
- **Não verificado:** leitores de tela de verdade (só a marcação), outros navegadores além do do app, e impressão.

## Falha de uma fonte (23/12/2026)

Quando uma fonte não entrega a informação, os dois modos mostram uma frase curta; o motivo técnico (o mesmo de antes) fica só no
detalhado, em "Detalhes técnicos", recolhido. O que o texto acima diz sobre "motivos" aparecerem nos dois modos passa a valer para a frase.

- Regra em `src/app/falhas-das-fontes.js`: tipo do erro ou texto fixo escrito pelos conectores. Causas: não encontrado, conexão, tempo
  esgotado, resposta de erro do serviço, formato inesperado, endereço recusado, cálculo impossível e desconhecida.
- A mesma frase em dois ou mais campos aparece uma vez no alto do bloco; cada campo continua com o selo "indisponível" e sem valor.
- Também na lista de municípios do IBGE, no aviso de cópia antiga (CAPAG/CAUC), no Transferegov e na dica da tabela do lote (só quando o
  bloco inteiro falhou).
- **Revisão (23/12/2026):** resposta do Siconfi sem a lista `items` agora é formato inesperado e encerra a busca (lista vazia segue
  para o período anterior, como antes). Transferegov separa tempo, rede e erro não identificado. Causas acrescentadas: informação
  repetida (nenhuma é escolhida) e resposta não confirmada como do município.
- **Sem segurança para separar:** consulta do Transferegov não confirmada (a tela do site às vezes ignora o filtro); indicador A e
  Siconfi quando o item esperado some de uma resposta bem formada (ausência x mudança de rótulo). Rotas do Google e erros do
  servidor local não mudaram.
- Testes: `tests/unitarios/mensagens-de-falha.test.js` (dados simulados). Tela conferida com servidor simulado, em computador e em 375 px.

**0.8.8 (23/12/2026):** sem a lista de municípios do IBGE, a busca, as UFs, o Transferegov e o lote respondem 503 com a frase simples e
nenhum município é aceito; o detalhe técnico fica na busca, só no modo detalhado. Na tabela do lote a frase da fonte que falhou (inteira ou
em parte) fica escrita na célula, nos dois modos; o motivo técnico fica em "Ver detalhes". Teste: `lista-de-municipios-falha.test.js`.

**Depois do 0.8.8 (23/12/2026), sem pacote:** município do lote com falha total mostrava o texto bruto do erro no mouse, também no
simplificado. Agora o mouse mostra só "Não foi possível consultar este município." e o texto técnico fica em "Detalhes técnicos",
recolhido, apenas no detalhado.
