# Aplicação web — Etapa 6: rotas até a capital pelo Google Maps (só na tela)

## Status: implementado e validado com um "Google falso" em 09/11/2026 — **DESLIGADO por padrão**

- Na implementação (09/11/2026) nenhuma chamada real ao Google tinha sido feita. **Atualização:** em **14/11/2026** houve **uma
  consulta real autorizada pelo usuário**, de **Tauá-CE (2313302) a Fortaleza-CE**, com resultado de **343,5 km** (**uma chamada**;
  contador local em 1 de 300 no mês 2026-11). O resultado ficou só na tela. A chave usada foi criada pelo usuário. O custo dessa
  chamada **não foi conferido no faturamento**: não se afirma que foi zero. Nenhuma cota do Google foi testada.
- O recurso **só será ligado depois que você confirmar** a cota diária, a cota por minuto, a franquia disponível e a
  conta de faturamento (checklist abaixo). Este código não liga nada sozinho.
- **Commit e envio concluídos:** a etapa 6 foi aprovada pelo usuário, entrou no commit **`d5a9b19`** (14/11/2026) e foi enviada ao
  GitHub (está na `main` remota).

## Consumo desde a 0.8.0 (rotas junto com a consulta)

- **Cada município consultado pode consumir uma chamada; um lote, até 30.** Não são repetidas as rotas que já estão na tela.
- O limite de **300 por mês é local, de cada computador**. **Não controla o total** de várias máquinas que usem a mesma chave e **não é
  proteção da cota global**: a cota do projeto no Google (100/dia) é compartilhada e o aplicativo não vê o uso das outras máquinas.
- O mini mapa **não está planejado** (retirado do roadmap em 23/12/2026).

## Consumo mostrado em cada rota (0.8.5, 23/12/2026)

| Texto na linha | Quando | Contador local |
|---|---|---|
| Não consumiu chamada | capital, sem coordenadas, configuração, chave, limite, cancelada antes do envio | não muda |
| Chamada contabilizada pelo app; não confirma cobrança do Google | o Google respondeu (sucesso ou erro) | +1 |
| Considerada consumida pelo app; o Google não confirmou o resultado | pedido iniciado sem resposta (rede, tempo esgotado, erro interno) | +1 |
| Considere consumida: o pedido estava em andamento... | a página não recebeu a resposta do app (cancelamento, conexão local) | pode ter +1 |

É o contador deste computador, não a cobrança do Google. Cancelar na tela não interrompe um pedido já entregue ao aplicativo.

## Onde a rota aparece (0.8.4, 23/12/2026)

Só no painel "Rotas até a capital": selecionados na ordem da lista, depois os consultados fora dela. Não há mais bloco de rota no
resultado do município nem coluna de rota na tabela do lote.

## Sem cache de resultado (0.8.3, 23/12/2026)

- A memória de rotas da 0.8.2 foi **removida** (servidor e navegador). Não reintroduzir sem confirmação jurídica.
- Cada consulta que a pessoa inicia consulta a rota de novo e **conta**. Recarregar a página não consulta nada.
- O valor fica só na página aberta. Com distância na tela há um aviso e o navegador pergunta antes de atualizar ou fechar.

## Decisões aprovadas (09/11/2026)

| Decisão | Como ficou |
|---|---|
| Provedor | **Google Maps Routes API**, resultado **só na tela** |
| Limite do aplicativo | **300 consultas por mês**, no horário do Pacífico (`America/Los_Angeles`) |
| Cota rígida no Google Cloud | **100 por dia e 100 por minuto** (configuradas por você; o app não consegue conferi-las). *Atualizado em 28/11/2026; antes eram 60 por dia e 20 por minuto.* As cotas são do **projeto do Google da empresa**, compartilhadas por todos os computadores dela (que usam a mesma chave da empresa); **não se separam por computador nem por chave**. O limite de 300 por mês é **de cada computador**, e a cota diária do projeto pode bloquear mesmo com saldo mensal (ver "Instalações independentes, cotas e ritmo") |
| O que conta | **Toda tentativa**, contada e gravada em disco **antes** da chamada; **sem tentativas automáticas** |
| Persistência | O contador permanece após reiniciar o servidor |
| Criação do contador | Em zero **somente na configuração inicial, com o recurso desligado**. Depois de ligado, contador ausente, inválido ou sem cópia válida **bloqueia** as chamadas; nunca reinicia em zero sozinho |
| Lote maior que o saldo | **Recusado por inteiro**, antes de qualquer chamada |
| Desligado por padrão | Sim (`GOOGLE_ROTAS_ATIVO=nao`) |
| Excel | Aba "Rotas" **sem nenhum valor do Google**, explicando que a consulta é só na tela |
| Resultado | **Não** vai para cache, histórico, `dados/`, JSON, logs, `localStorage` nem para o resultado do lote; some ao recarregar |
| Mapa | Nenhum. Nada é combinado com mapa de outro provedor |

## O que os termos do Google permitem (conferido nos documentos oficiais em 06–09/11/2026)

- **Mostrar sem mapa:** permitido (Termos Específicos, cláusula 19.1). **Não** usar com mapa de outro provedor (19.2; 3.2.3(e)).
- **Guardar:** só latitude/longitude por até 30 dias (19.3). **Distância não pode ser guardada** (3.2.3(b)).
- **Exportar:** proibido "export, extract, or otherwise scrape … for use outside the Services", incluindo "store" (3.2.3(a)).
  Por isso o Excel não leva o valor.
- **Atribuição:** texto "Google Maps" (Roboto/Sans-Serif, peso 400, 12–16 sp, cor `#5E5E5E`, branca no tema escuro), `translate="no"`,
  no mesmo contêiner visual, distinto do resto, sem misturar com outras fontes.
- **Aviso ao usuário (3.2.2(a)):** o painel traz os links dos Termos Adicionais do Google Maps/Google Earth e da Política de Privacidade.
- **Parecer jurídico:** o suporte do Google não dá consultoria jurídica nem exceções. **Recomenda-se validar com o jurídico da empresa.**

Fontes: [Termos de Serviço](https://cloud.google.com/maps-platform/terms) ·
[Termos Específicos](https://cloud.google.com/maps-platform/terms/maps-service-terms) ·
[Políticas e atribuições da Routes API](https://developers.google.com/maps/documentation/routes/policies) ·
[Uso e faturamento da Routes API](https://developers.google.com/maps/documentation/routes/usage-and-billing) ·
[Preços](https://developers.google.com/maps/billing-and-pricing/pricing) ·
[Visão geral de preços](https://developers.google.com/maps/billing-and-pricing/overview) ·
[Gestão de custos](https://developers.google.com/maps/billing-and-pricing/manage-costs) ·
[FAQ](https://developers.google.com/maps/faq) ·
[Segurança de chaves](https://developers.google.com/maps/api-security-best-practices).

## Custo (preço de lista lido em 09/11/2026) — **custo zero é requisito**

- SKU **Compute Routes Essentials**: **US$ 5,00 por 1.000 consultas = US$ 0,005 por consulta**, com **10.000 gratuitas por mês**.
- **US$ 0,15 corresponde a 30 consultas fora da franquia** (não a uma consulta). Enquanto houver franquia mensal, o uso básico não é cobrado.
- O limite do app (300 por mês) usa 3% da franquia de 10.000.
- **A franquia é agregada por conta de faturamento:** o Google "agrega o uso de todos os projetos vinculados à conta de faturamento".
  **Outro projeto da mesma conta que use o mesmo SKU pode consumir parte da sua franquia**, e o contador do app não enxerga isso.
  Criar uma segunda conta de faturamento para isolar **é tratado como violação** pela FAQ do Google: a saída é **verificar o uso**.
- Para ficar em Essentials o corpo da consulta fixa `travelMode: DRIVE`, `routingPreference: TRAFFIC_UNAWARE` **explícito**, sem
  `departureTime`, sem polilinha e com a máscara `routes.distanceMeters`. **O exemplo da documentação do Google usa `TRAFFIC_AWARE`
  (SKU Pro, US$ 10 por 1.000 e só 5.000 gratuitas): não copiar.** Há testes que travam esses campos.
- **Orçamento e alerta não bloqueiam cobrança.** O limite real é a cota. Não confie em orçamento como bloqueio.

## PORTÃO DE SEGURANÇA — antes de ligar (feito por **você**, no Google Cloud)

Se qualquer item **não puder ser confirmado**, **não ligue** e avise. O assistente não faz chamadas reais sem sua autorização separada.

1. **Cota diária de 100** (era 60 até 28/11/2026): console → Google Maps Platform/APIs e serviços → **Cotas** → Routes API → a linha de **Compute Routes** por dia
   → definir **100**. **Anote o nome exato** exibido. (A documentação pública só lista o padrão de 3.000 por minuto; o nome da cota diária
   **não foi confirmado** por falta de acesso ao console. Se não houver linha diária editável, **pare**.)
2. **Cota por minuto de 100** para a mesma API (era 20 até 28/11/2026).
3. **Que as cotas realmente bloqueiam:** o texto oficial diz que ao atingir a cota "your service stops responding". **Não foi testado.**
   Um teste controlado (baixar a cota para um valor mínimo e fazer poucas chamadas reais) **só será feito com sua autorização expressa
   e com a chave criada por você**.
4. **Franquia disponível:** relatório de faturamento do mês, filtrado pelo SKU "Routes: Compute Routes Essentials" e **agrupado por projeto**:
   nenhum outro projeto da conta deve estar consumindo. Conferir a lista de projetos vinculados à conta.
5. **Chave:** criada por você, restrita à **Routes API** e, se o computador tiver IP público estável, também por **IP**
   (o Google diz que você responde pelo custo de abuso de chave sem restrição).
6. **Orçamento com alertas** (só aviso).

### Como ligar (só depois do portão)

```bash
copy .env.example .env
npm.cmd run rotas:iniciar-contador
```

1. No `.env`, preencha `GOOGLE_MAPS_ROUTES_API_KEY` (o `.env` nunca vai para o Git).
2. **Antes de ligar**, rode `npm.cmd run rotas:iniciar-contador` (cria o contador em zero; recusa se o recurso já estiver ligado).
3. Troque `GOOGLE_ROTAS_ATIVO=nao` por `GOOGLE_ROTAS_ATIVO=sim` e reinicie o servidor.
4. Sem o contador, ligado, **bloqueia** (503) e **não** cria um novo em zero. Se isso acontecer: restaure de `dados/rotas-google-contador-copias/`
   ou resolva manualmente; **não** apague o contador para "zerar".

## Como funciona

**Desde a 0.8.0 (22/12/2026), a rota acompanha a consulta.** "Consultar" (um município) e "Consultar selecionados" (lote) também pedem a
rota de cada município, sem outro clique nem confirmação; o botão do painel continua (com confirmação) para refazer as dos selecionados.

- Uma consulta por município, uma de cada vez, no ritmo de sempre (lote de 30 = até 30 chamadas, cerca de 4 minutos). O que já está na
  tela ou na fila não é consultado de novo (só em memória da página). Abrir, buscar, selecionar, recarregar ou "Ver detalhes" não consultam.
- O limite mensal é o mesmo: o lote maior que o saldo é recusado por inteiro e o servidor reserva no contador antes de cada chamada.
- Sem tentativa automática. Cota ou chave recusada pelo Google para a fila na primeira recusa.
- Desligada, sem chave, sem saldo ou cancelada: "não consultado" com o motivo, sem distância.

- `GET /api/rotas-google/estado` · `POST /api/rotas-google/verificar-lote` · `POST /api/rotas-google/consulta/:codigo`
  (JSON, origem local, `Cache-Control: no-store`). **Nenhuma rota guarda o resultado.**
- **Servidor sem estado** (`src/app/rotas-google.js`): valida o código, pega a sede e a capital **por código IBGE**, espera o ritmo
  (**≥ 7,5 s entre o início de uma chamada e o da seguinte, por computador**, 8 por minuto, **uma de cada vez**: as consultas passam
  por uma fila e nunca são simultâneas na mesma instalação; ver "Instalações independentes, cotas e ritmo"), **reserva a tentativa no contador (gravada em disco)**, faz **uma** chamada
  e devolve o resultado só a quem pediu. O único "estado" é o instante da última chamada (ritmo).
- **Conector do Google** (`src/connectors/google-rotas/`): uma chamada, chave **só no cabeçalho** `X-Goog-Api-Key`, motivos de erro
  **fixos** (nunca o texto do Google), resposta sem distância ou implausível vira "indisponível" (**nunca zero**), 15 s de limite,
  nenhuma repetição.
- **Só a URL exata e nenhum redirecionamento (desde 02/12/2026):** `src/connectors/google-rotas/origem-oficial.js` aceita só
  `https://routes.googleapis.com/directions/v2:computeRoutes` (sem query nem fragmento) e faz **uma única requisição por consulta**
  (`redirect: 'manual'`). **Qualquer resposta 3xx encerra a consulta** ("indisponível", código `REDIRECIONAMENTO_RECUSADO`, motivo fixo, e
  **a tentativa conta**): sem segunda requisição, e o `Location` nunca é lido, mostrado nem registrado. Assim **1 requisição = 1 consulta**
  no contador local (a contagem mensal, as cotas e o intervalo de 7,5 s não mudaram). A chave só vai no cabeçalho da chamada inicial à URL
  oficial exata: nunca em outro endereço, na URL, em erro ou em log. Não executado contra o Google real (só testes simulados). Detalhes em
  `docs/kit-lgpd-produto.md` (Fase 7).
- **Plausibilidade:** resultado menor que 95% da distância em linha reta entre os pontos do IBGE é recusado (continua contando).
- **Município que é a capital:** "não se aplica" (sem chamada, sem contagem, sem zero).
- **Contador** (`src/app/rotas-contador.js`, `dados/rotas-google-contador.json`): só mês e contagem (nenhum município, valor ou coordenada),
  gravação atômica, verificação SHA-256 (**corrupção acidental, não proteção contra adulteração**), cópias de recuperação (20), quarentena
  de arquivo inválido, **o maior uso conhecido vence** se o principal voltar no tempo, mês do arquivo **depois** do mês atual do Pacífico
  **bloqueia**, virada de mês (Pacífico) começa em zero e guarda o histórico mensal. Serialização **dentro de um processo** (a porta impede
  dois servidores).
- **Navegador** (`src/app/public/rotas.js`): painel separado "Rotas até a capital" com a atribuição "Google Maps"; confirmação antes de
  consultar; resultados só em uma estrutura da página (`resultadosRotas`), **nenhum armazenamento** do navegador; "Limpar resultados da tela".
- **Chave:** lida do `.env`/ambiente, mantida só na memória do serviço e **apagada de `process.env`**; nunca devolvida, nem em log, URL ou arquivo.

## Instalações independentes, cotas e ritmo (decisão do usuário em 28/11/2026)

A decisão de instalação independente (28/11/2026) não mudou o comportamento. Depois, por decisão do usuário, o intervalo entre
consultas por computador passou de **3,2 s para 7,5 s** (`INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS = 7_500`; ver "Ritmo", abaixo).
Cotas, limite mensal de 300 e resultado das rotas **não mudaram**.

### Uma instalação por computador, sem servidor central

- O aplicativo é **instalado independentemente em cada computador** (`127.0.0.1`). **Não há servidor central.**
- São **locais a cada instalação**: `dados/` (conferências manuais e seu histórico), `exportacoes/`, o lote/fila de consultas, o cache
  e o **contador de 300 consultas por mês**. **Não há fila, histórico nem dados compartilhados pela empresa**: uma instalação não vê o
  que a outra registrou.
- **Limite local:** 300 por mês **por instalação**. Uma empresa com **dez instalações** pode chegar, pelo limite local, a **até 3.000
  consultas no mês**. Nenhum contador enxerga os outros.
- **Sem login, a identidade do operador não é verificada**: o "responsável" da conferência é autodeclarado em cada instalação.
- **Sem cópia externa, uma falha no computador** (disco, roubo, formatação) **pode perder os dados daquela instalação.** As cópias
  locais de recuperação **continuam como estão** (50 das conferências em `dados/copias/` e 20 do contador): protegem contra corrupção
  acidental, **não** contra a perda do computador. **Não será configurado backup externo** (decisão do usuário de 28/11/2026): os
  dados e as cópias ficam só neste computador, e falha, roubo ou perda do equipamento pode causar a perda dos dados desta instalação.

### Chave e projeto do Google de cada empresa

- **Cada empresa cliente usa o próprio projeto e a própria conta de faturamento do Google Cloud.** **Todas as instalações daquela
  empresa usam a mesma chave de API da empresa**, configurada no `.env` de cada computador dela.
- **O instalador nunca inclui a chave de teste nem qualquer chave da nossa conta.** Instalação nova começa **desligada**
  (`GOOGLE_ROTAS_ATIVO=nao`, como no `.env.example`).
- **As cotas do Google são do projeto da empresa, compartilhadas por todos os computadores dela.** Elas **não se separam por
  computador nem por chave** (mesmo que alguém criasse outra chave no mesmo projeto, as cotas continuariam as mesmas). Cada computador
  continua **independente** só no que é local: dados, fila e contador de 300 por mês. (A franquia gratuita é agregada ainda acima,
  **por conta de faturamento**: ver "Custo".)
- **A cota diária do projeto pode bloquear chamadas mesmo quando um computador ainda tem saldo mensal.** O contador local de um
  computador pode mostrar, por exemplo, 250 consultas restantes no mês, e mesmo assim o Google recusar a chamada porque o projeto da
  empresa já usou as **100 do dia** (somando todos os computadores). Dez instalações somam até 3.000 por mês no limite local, mas o
  projeto atende no máximo **100 por dia**: quatro lotes de 30 no mesmo dia já passam disso.
- Quando a cota do Google é atingida, o Google recusa a chamada. **Como o aplicativo conta a tentativa antes de chamar, a tentativa
  recusada também gasta o contador local** daquele computador, sem repetição automática, e o município aparece como "indisponível".

### Ritmo: 7,5 s entre consultas em cada computador (decisão do usuário)

- **Implementado:** no máximo **1 chamada a cada 7,5 s por computador** = 60 ÷ 7,5 = **8 por minuto**. O intervalo conta do início
  de uma chamada ao início da seguinte. As consultas de uma instalação passam por **uma fila**: mesmo que cheguem pedidos ao mesmo
  tempo (duas abas, por exemplo), elas saem **uma de cada vez**, nunca simultâneas. Antes era 3,2 s (18,75 por minuto).
- **Premissa:** **até 10 instalações ativas por empresa**, todas no **mesmo projeto do Google Cloud** (mesma chave). Nesse cenário,
  10 × 8 = **80 consultas por minuto no projeto**, uma **margem de 20 %** sob a **cota compartilhada de 100 por minuto**.
- **O que o ritmo NÃO faz:** não controla nem garante a **cota diária compartilhada de 100 consultas** do projeto. Cada instalação
  continua com o **seu contador mensal local** (300), e nenhuma enxerga as outras. O **limite diário deve ser acompanhado no Google
  Cloud** (console → Cotas da Routes API, e relatório de uso). Com 10 instalações, 100 consultas no dia se esgotam em cerca de
  **1 min 15 s** de lotes simultâneos a 80 por minuto.
- **Se a premissa mudar** (mais de 10 instalações ativas no mesmo projeto, ou outra cota por minuto), a margem deixa de valer. Conta:
  intervalo mínimo (s) ≥ 60 × instalações ativas ÷ (0,8 × cota por minuto do projeto). Exemplos para referência:

| Intervalo por computador | Por minuto (1 computador) | 10 computadores juntos | Margem sob 100/min | Lote de 30 leva (aprox.) |
|---|---|---|---|---|
| 3,2 s (anterior) | 18,75 | 187,5 | **excede** | 1 min 33 s |
| **7,5 s (atual)** | **8** | **80** | **20 %** | **3 min 38 s** |
| 10 s | 6 | 60 | 40 % | 4 min 50 s |

  *(Tempo do lote = 29 intervalos entre 30 chamadas, sem contar a resposta do Google.)*
- **Testes:** os testes unitários conferem o valor de 7,5 s, a conta 10 × 8 ≤ 80 % de 100, a espera entre duas consultas seguidas e
  que pedidos simultâneos na mesma instalação saem um de cada vez, com pelo menos 7,5 s entre os inícios (com relógio falso, sem Google).

### Limites por cliente no `.env` (decisões do usuário em 15/12/2026; **implementado; `rotas-configuracao.test.js` e `env.test.js` passaram em 16/12/2026, tela não conferida**)

Cada empresa cliente tem o próprio projeto, cotas e faturamento no Google; por isso os valores que antes eram fixos no código passam a
vir da configuração do cliente, **pelo mecanismo de sempre** (`.env` da instalação, `ENV_FILE`/`APP_DADOS`; `src/app/env.js` ganhou 4
chaves na lista fixa). Código: `src/app/rotas-configuracao.js` (só lê números e calcula: sem arquivo, rede, log nem chave).

| Variável (todas opcionais) | O que é | Faixa | Padrão |
|---|---|---|---|
| `GOOGLE_ROTAS_LIMITE_MENSAL` | **Limite local deste computador** por mês (horário do Pacífico). Pode ser **reduzido**, **nunca passa de 300**. | 1 a 300 | 300 |
| `GOOGLE_ROTAS_INSTALACOES_ATIVAS` | Computadores da empresa que usam a mesma chave ao mesmo tempo. **Valor informado**: o aplicativo não vê os outros computadores. | 1 a 100 | 10 |
| `GOOGLE_ROTAS_COTA_POR_MINUTO` | Cota por minuto do **projeto** do Google, como o cliente a configurou. **Valor informado**, não verificado nem controlado. | 1 a 10.000 | 100 |
| `GOOGLE_ROTAS_COTA_DIARIA_INFORMADA` | Cota diária do **projeto**, **só para exibição** (não entra em nenhuma conta, limite ou ritmo). **Valor informado**, não verificado nem controlado. | 1 a 1.000.000 | 100 |

- **O contador continua independente em cada computador:** o limite local **não limita o total da empresa** (dez instalações podem somar
  até 10 × o limite local). A cota diária é **compartilhada por todo o projeto**, e o aplicativo **não vê o uso agregado** dos outros
  computadores; ela pode bloquear consultas mesmo com saldo mensal local.
- **Intervalo entre consultas, derivado, nunca configurável diretamente:** `60 × instalações ativas ÷ (0,8 × cota por minuto)` segundos
  (em ms: `75.000 × instalações ÷ cota`, arredondado para cima). **Piso de 7.500 ms**: se a fórmula der menos, vale o piso (uma cota por
  minuto alta não acelera o ritmo). **Teto de 10 minutos** (acréscimo de proteção, não pedido: acima disso a tela ficaria esperando; a
  configuração é recusada). Padrão (10 e 100) = 7,5 s, igual ao de antes. Exemplos: 20 instalações com cota 100 = 15 s; 3 com cota 7 =
  32,143 s; 10 com cota 400 = 1,875 s, logo vale 7,5 s.
- **Ausência de configuração mantém tudo como estava** (300, 7,5 s, cotas 100 e 100; o `.env.example` traz as quatro linhas
  **comentadas**).
- **Valor inválido NUNCA cai no padrão** (inteiro só com algarismos; sem sinal, decimais, expoente, zeros à esquerda nem separadores;
  variável definida e vazia também é inválida; acima de 300 no limite mensal é inválido, não "corrigido" para 300). A configuração fica
  **inválida** e as rotas **bloqueadas** (`CONFIGURACAO_INVALIDA`, 503) **antes de qualquer leitura ou gravação do contador e antes de
  qualquer chamada**: nada é consultado nem contado. A tela mostra, **nos dois modos**, qual variável e qual regra (nunca o valor
  digitado), e o botão de consultar fica desativado. Com o recurso **desligado** continua valendo "desligado", e o aviso de configuração
  inválida aparece junto, para corrigir antes de ligar. Para corrigir: editar o `.env` e **fechar e abrir** o aplicativo (a configuração é
  lida na partida).
- **Tela (visualização detalhada):** bloco "Parâmetros das rotas neste computador" com o valor ativo de cada um e a origem ("padrão" ou
  "informado no .env"), rotulando o que é **limite local**, o que é **valor informado** (não verificado nem controlado) e a **cota
  compartilhada do projeto**, e o cálculo do intervalo. Na simplificada só aparece o aviso de configuração inválida.
- **Não mudou:** contar e gravar **antes** de cada chamada, sem tentativas automáticas, uma consulta por vez, URL exata do Google sem
  redirecionamento, resultado só na tela (nada guardado nem exportado), a chave só no servidor. Nenhuma chamada real ao Google foi feita.
  O `.env` real não foi lido nem alterado.
- **Fora desta entrega:** o assistente da primeira execução (etapa 6 do instalador) e o acompanhamento da cota diária no Google Cloud.
  Entra no candidato **0.3.0** (16/12/2026); o instalado (0.2.0) não tem esta configuração.
- **Testes (passaram na suíte completa de 16/12/2026):** `tests/unitarios/rotas-configuracao.test.js` (novo: padrões, valores válidos, fórmula e piso, valores
  inválidos, `.env` simulado, bloqueio antes do contador com espiões, limite reduzido, ordem "contar antes", `.env.example`, tela nos dois
  modos) e `env.test.js` (lista de chaves aceitas, atualizada).

## Pontos do IBGE e limitações (documentadas na tela e no Excel)

- **Fonte:** IBGE, [Localidades do Brasil 2022](https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/)
  (`Localidades_Brasil_shp.zip`, 4.511.488 bytes, SHA-256 `1C0BEC39…382CA9`), datum SIRGAS 2000 (EPSG:4674).
- **Desde 22/12/2026 a tabela vem dentro do programa** (`src/connectors/localidades-ibge/tabela-2022.js`, 5.569 sedes e 26 capitais),
  porque o servidor de arquivos do IBGE falhou no uso real. **Nada é baixado e não há cópia alternativa**; município fora da tabela sai
  "indisponível" e o Google não é chamado. O download e a guarda de origem dele foram removidos. A tabela foi gerada em 22/12/2026, sem
  rede, a partir da cópia que o próprio aplicativo baixou do endereço oficial em 18/12/2026 (a proveniência está no arquivo). Para
  atualizar: baixar o `.zip` à mão e rodar `node exemplos/gerar-tabela-localidades.js <zip>` (o teste confere contagens por UF e hash).
- **Associação sempre por código IBGE** (`CD_MUN`); o nome diverge em casos como "Bom Jesus de Goiás" (no IBGE-Localidades: "Bom Jesus").
- **Sede** = registro "Sede Municipal" (5.569, um por município); **capital** = "Capital Estadual" (26, um por UF, lista fixa conferida
  contra o arquivo). Se as contagens mudarem, o conector **erra** em vez de escolher em silêncio. Brasília e Fernando de Noronha ficam fora.
- **Limitações:** o ponto representa **a sede da localidade segundo o IBGE, não necessariamente o endereço da prefeitura**; o significado
  exato do ponto e a precisão posicional **não constam** nos arquivos nem nas páginas que pudemos ler; a coordenada vem da geometria
  (6 casas decimais), não dos campos do `.dbf` (4 casas); a **distância pode variar** conforme a rota que o Google calcular e ao longo do
  tempo; é rota de carro **sem trânsito em tempo real**.
- **Leitura sem subir o Node:** leitor próprio de `.zip` (só `node:zlib`), `.shp` e `.dbf`, **Node 18+**, sem dependência nova (`node:sqlite` rejeitado:
  exige Node ≥ 22.5).

## Excel

A aba **"Rotas"** (antes "Rotas (pendente)") tem **uma linha por município**: capital de destino (lista fixa do IBGE), situação
("não exportado: consulta disponível só na tela" ou "não se aplica (o município é a própria capital)"), a coluna de distância
**sempre vazia** e a explicação dos termos. "Fontes e notas" explica o mesmo. Nenhum valor do Google chega ao Excel (há teste e varredura do código).

## Testes (09/11/2026)

- `npm.cmd test`: **277** (eram 185), todos passando — IBGE (ZIP, shapefile, extração, cache), cliente do Google com `fetch` simulado,
  contador mensal (fuso do Pacífico, horário de verão, virada de mês, falhas de disco, concorrência), serviço, leitor de `.env` e **varreduras
  de segurança** (chave, armazenamento do navegador, atribuição, sem mapa, isolamento dos conectores, Node 18, dependências).
- `npm.cmd run test:rede`: **27** (eram 13), todos passando — servidor real com **Google falso** (pré-carregamento que troca o `fetch`):
  desligado por padrão, chave só no cabeçalho, conta antes de chamar, sem cache, persistência após reiniciar, 300ª/301ª, lote recusado por
  inteiro, contador ausente/inválido bloqueia, mês futuro, nada gravado fora do contador; e o arquivo **real** do IBGE (5.569/26/1).
- Interface validada no navegador do app com o Google falso: desligado, ligado, ritmo, resultados, recarregar (sem nenhum armazenamento),
  lote recusado por inteiro (298 usadas) e limite de 300 atingido. A confirmação (`confirm`) foi aceita por script no teste.
- `npm audit`: **0**. **Nenhuma dependência instalada.** Conectores IBGE, Siconfi, CAPAG e CAUC **não foram alterados**.

## Mini mapa das rotas: não planejado (retirado do roadmap em 23/12/2026)

Decisão do usuário: não haverá a Maps JavaScript API nem alternativa de mini mapa que dependa de serviço externo. O mapa seria apenas
visual e criaria complexidade de serviço externo (chave de navegador, restrições, faturamento, configuração e manutenção). Nada tinha
sido implementado; as rotas atuais não mudam. Registro histórico: [`mini-mapa-planejamento.md`](mini-mapa-planejamento.md).

## Não feito / não verificado

- **Uma única chamada real** até aqui (14/11/2026, autorizada: Tauá → Fortaleza, 343,5 km). **Preço cobrado e SKU efetivo não foram
  verificados** no relatório de faturamento, e não se afirma custo zero (conferir lá o SKU "Compute Routes Essentials" e o valor).
- **Nome exato da cota diária e bloqueio efetivo** das cotas de 100/dia e 100/min (antes 60/dia e 20/min): **não confirmados** (exigem o console).
- **Franquia livre de outros projetos:** não verificável pelo app.
- O significado e a precisão do ponto do IBGE seguem **não documentados** nas fontes lidas.
- Captura de tela da interface não foi possível (janela sem renderizar); a validação foi por leitura do DOM.
- O Excel não foi aberto no Excel real depois desta mudança: conferir a aba "Rotas".
