# Consulta de dados de prefeituras brasileiras

Aplicação em Node.js para reunir dados públicos de prefeituras brasileiras
e mostrá-los na tela.

> **22/12/2026:** os resultados consultados aparecem só na tela; não são gravados nem exportados. A exportação para Excel descrita
> abaixo foi **removida**. No pacote, o aplicativo abre sem deixar a janela preta. Detalhes em `CLAUDE.md`, "Decisões de 22/12/2026".

## Status atual

- **Etapa 2** — conector IBGE (localidades + população estimada), validado
  por execução real. Veja [`docs/etapa-02-ibge.md`](docs/etapa-02-ibge.md).
- **Etapa 3** — conector Siconfi (% despesa com pessoal, % DCL/RCL, % DCL/RCL
  ajustada), passou por conferência manual para Tauá-CE. Veja
  [`docs/etapa-03-siconfi.md`](docs/etapa-03-siconfi.md).
- **Etapa 4** — conector CAPAG (Tesouro Transparente/CKAN). O arquivo é
  baixado e lido (`read-excel-file`, `npm audit` sem vulnerabilidades, segundo
  a execução do usuário) e a descrição do recurso fornece a referência do
  arquivo e o ano-base. A revisão 4 usa o bloco A–D documentado pelos
  metadados oficiais (conferindo os rótulos reais) e deixa o bloco Y–AB só no
  diagnóstico. **Revisão 4 validada por execução em 06/11/2026** (Tauá: CAPAG
  "B", referência 01/09/2026, ano-base 2025, todos os rótulos A–D conferem). Veja
  [`docs/etapa-04-capag.md`](docs/etapa-04-capag.md).
- **Etapa 5** — conector CAUC (Tesouro Transparente/CKAN, CSV dos municípios).
  Devolve os 28 itens do extrato (1.1 a 5.7) com o valor original (data de
  validade, `!` ou `Desabilitado`) e **sem** concluir regular/irregular.
  Complementar: não preenche lacunas de outras fontes. Executado por mim em
  06/11/2026 só para Tauá-CE. Veja [`docs/etapa-05-cauc.md`](docs/etapa-05-cauc.md).

Regras e decisões do projeto: [`docs/regras-do-projeto.md`](docs/regras-do-projeto.md).

- **Etapa 6** — Transferegov: nenhuma API aberta publica irregularidades/inadimplências
  por município. Desde 18/12/2026 há uma **consulta sob demanda** da tela de acesso livre
  "Registro de Irregularidade" (um município por vez, só na tela). Veja
  [`docs/etapa-06-transferegov.md`](docs/etapa-06-transferegov.md).

- **Aplicação web, etapa 1** — esqueleto **local** (só em 127.0.0.1): uma página
  que consulta um município por código IBGE e mostra IBGE, Siconfi, CAPAG e CAUC
  em blocos separados, com status, referência e data de coleta. Executado para
  Tauá-CE em 06/11/2026. Veja [`docs/app-web-etapa-01.md`](docs/app-web-etapa-01.md).

- **Aplicação web, etapa 2** — busca de municípios por nome, código ou UF (lista
  do IBGE em cache: 5.571 registros, dos quais 5.569 municípios selecionáveis;
  Brasília e Fernando de Noronha aparecem como "Sem prefeitura") e seleção de
  vários, com UF e código visíveis. Só seleção e visualização; a consulta em lote é a etapa 3. Executada
  e validada na interface em 06/11/2026. Desde 03/12/2026 a seleção fica salva num arquivo local
  (`preferencias/selecao-municipios.json`; no pacote portátil, em `%LOCALAPPDATA%\ConsultaPrefeituras`), fora do
  Git, e não mais no navegador. Veja
  [`docs/app-web-etapa-02.md`](docs/app-web-etapa-02.md).

- **Aplicação web, etapa 3** — consulta em **lote** dos municípios selecionados
  (máx. 30, 2 por vez), com progresso, cancelamento e **cache em memória dos
  arquivos nacionais de CAPAG e CAUC** (baixados uma vez e reaproveitados). Os
  conectores CAPAG e CAUC foram refatorados com autorização, sem mudar a saída.
  Testes unitários (`npm.cmd test`) e com rede (`npm.cmd run test:rede`),
  executados em 07/11/2026. Veja [`docs/app-web-etapa-03.md`](docs/app-web-etapa-03.md).

- **Aplicação web, etapa 4** — **exportação para Excel** de um lote terminado
  (`.xlsx` com 6 abas na etapa 4; na etapa 5 ganhou a sétima, "Transferegov
  ocorrências"). Fontes e status separados, valor ausente = célula
  vazia (nunca zero), texto protegido contra fórmulas, arquivos em `exportacoes/`
  (fora do Git, nunca sobrescreve). Dependência nova, fixa e auditada:
  `write-excel-file` 4.1.1. Veja [`docs/app-web-etapa-04.md`](docs/app-web-etapa-04.md).

- **Desde a 0.8.1:** a conferência manual foi retirada da tela **e do servidor** (sem rotas e sem código que grave ou altere registros). O item abaixo é histórico.
- **Aplicação web, etapa 5** — **conferência manual do Transferegov**: a pessoa registra
  na aplicação o que conferiu à mão (4 estados: não conferido [padrão], conferido sem
  ocorrência, conferido com ocorrência, não foi possível confirmar), com histórico,
  controle de versão e aviso visual para conferência com mais de 30 dias (só aviso: não
  altera o estado). **A consulta automática do Registro de Irregularidade (só na tela) não preenche a conferência** e o CAUC não preenche
  esses dados. Os registros e as cópias de recuperação ficam em `dados/`, só neste computador (fora
  do Git e dos backups de código). **Não há backup externo:** falha, roubo ou perda do equipamento
  pode causar a perda dos dados desta instalação; as cópias locais não protegem contra isso. Excel com 9 abas (duas delas com a consulta automática do Transferegov). Veja
  [`docs/app-web-etapa-05.md`](docs/app-web-etapa-05.md).

- **Aplicação web, etapa 6** — **rotas até a capital pelo Google Maps, só na tela**:
  distância de carro (km) entre a sede e a capital (pontos do IBGE, por código, tabela dentro do programa), junto de
  cada consulta de município ou lote que você iniciar (desde a 0.8.0), com a atribuição "Google Maps". **Cada município pode consumir
  uma chamada (até 30 por lote).** O limite de 300/mês é **de cada computador** e **não controla o total** de várias máquinas com a mesma chave. **Desligada por padrão** e **sem nenhuma chamada real feita**: só liga depois
  de você confirmar as cotas no Google Cloud. Limite de **300 consultas por mês** (horário do Pacífico),
  contado antes de cada chamada, persistente, sem tentativas automáticas. **O resultado não é guardado
  nem exportado** (termos do Google): some ao recarregar, e cada nova consulta conta outra chamada. Não há mais exportação para Excel.
  Veja [`docs/app-web-etapa-06.md`](docs/app-web-etapa-06.md) (inclui o checklist para ligar).

Ainda não implementados: Transferegov no lote e no Excel, banco de dados e
agendador. A distância até a capital existe só na tela (e desligada até a sua confirmação).

**Indicadores financeiros do IBGE (dois, distintos):**
- **(A) implementado em 14/11/2026** — "Transferências correntes (Percentual em relação às receitas
  correntes brutas realizadas)", **calculado** a partir dos componentes oficiais do IBGE para **2025**
  (transferências correntes ÷ total das receitas correntes × 100; Tauá: 86,2 %). A API não serve o
  percentual pronto para 2025. Sem dado de 2025, fica indisponível (nunca usa outro ano nem zero).
  Aparece na consulta, na interface e no Excel, com rótulo, ano, componentes, fórmula, fonte, URL e
  coleta. Veja [`docs/indicador-a-transferencias-correntes.md`](docs/indicador-a-transferencias-correntes.md).
- **(B) pendente e independente** — "Percentual das receitas oriundas de fontes externas": o rótulo aparece
  associado a 2015 e ao BSPN 2015 só em reprodução secundária; a planilha oficial do Tesouro inspecionada
  (16/11/2026) tem só dados agregados por esfera, sem o B, fórmula nem Tauá, e as planilhas individualizadas
  do BSPN 2015 não foram localizadas. Nada o preenche com o valor do A. Para retomar: localizar
  "Indicadores Municipais – Parte 1 e 2" ou outra fonte primária. Veja
  [`docs/pendencias-indicadores-ibge.md`](docs/pendencias-indicadores-ibge.md).

## Como rodar o que já existe

Requisitos: Node.js 18+. A etapa 4 precisa de `npm install` (dependência
`read-excel-file`). No PowerShell do Windows, use `npm.cmd`.

```bash
npm.cmd install
node exemplos/consultar-municipio.js 2313302
node exemplos/consultar-indicadores-fiscais.js 2313302
node exemplos/consultar-capag.js 2313302
node exemplos/consultar-cauc.js 2313302
```

Aplicação web local (abra http://127.0.0.1:3000):

```bash
npm.cmd run web
npm.cmd test
```
