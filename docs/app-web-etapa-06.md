# Aplicação web — Etapa 6: rotas até a capital pelo Google Maps (só na tela)

## Status: implementado e validado com um "Google falso" em 09/11/2026 — **DESLIGADO por padrão**

- **Nenhuma chamada real ao Google foi feita.** Nenhuma chave foi criada. Nenhuma cota do Google foi testada.
- O recurso **só será ligado depois que você confirmar** a cota diária, a cota por minuto, a franquia disponível e a
  conta de faturamento (checklist abaixo). Este código não liga nada sozinho.
- **Aguardando aprovação do usuário para o commit.** Não houve push.

## Decisões aprovadas (09/11/2026)

| Decisão | Como ficou |
|---|---|
| Provedor | **Google Maps Routes API**, resultado **só na tela** |
| Limite do aplicativo | **300 consultas por mês**, no horário do Pacífico (`America/Los_Angeles`) |
| Cota rígida no Google Cloud | **60 por dia e 20 por minuto** (configuradas por você; o app não consegue conferi-las) |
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

1. **Cota diária de 60:** console → Google Maps Platform/APIs e serviços → **Cotas** → Routes API → a linha de **Compute Routes** por dia
   → definir **60**. **Anote o nome exato** exibido. (A documentação pública só lista o padrão de 3.000 por minuto; o nome da cota diária
   **não foi confirmado** por falta de acesso ao console. Se não houver linha diária editável, **pare**.)
2. **Cota por minuto de 20** para a mesma API.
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

- `GET /api/rotas-google/estado` · `POST /api/rotas-google/verificar-lote` · `POST /api/rotas-google/consulta/:codigo`
  (JSON, origem local, `Cache-Control: no-store`). **Nenhuma rota guarda o resultado.**
- **Servidor sem estado** (`src/app/rotas-google.js`): valida o código, pega a sede e a capital **por código IBGE**, espera o ritmo
  (**≥ 3,2 s entre chamadas**, para respeitar 20 por minuto), **reserva a tentativa no contador (gravada em disco)**, faz **uma** chamada
  e devolve o resultado só a quem pediu. O único "estado" é o instante da última chamada (ritmo).
- **Conector do Google** (`src/connectors/google-rotas/`): uma chamada, chave **só no cabeçalho** `X-Goog-Api-Key`, motivos de erro
  **fixos** (nunca o texto do Google), resposta sem distância ou implausível vira "indisponível" (**nunca zero**), 15 s de limite,
  nenhuma repetição.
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

## Pontos do IBGE e limitações (documentadas na tela e no Excel)

- **Fonte:** IBGE, [Localidades do Brasil 2022](https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/)
  (`Localidades_Brasil_shp.zip`, 4.511.488 bytes, SHA-256 `1C0BEC39…382CA9`), datum SIRGAS 2000 (EPSG:4674). Cache de **dados do IBGE** em
  `cache/localidades-ibge-2022.json` (30 dias; cópia antiga com aviso se o IBGE falhar).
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

## Não feito / não verificado

- **Nenhuma chamada real ao Google.** Resposta real, preço cobrado e SKU efetivo **não foram verificados** (conferir o SKU no relatório de
  faturamento após as primeiras chamadas reais).
- **Nome exato da cota diária e bloqueio efetivo** das cotas de 60/dia e 20/min: **não confirmados** (exigem o console).
- **Franquia livre de outros projetos:** não verificável pelo app.
- O significado e a precisão do ponto do IBGE seguem **não documentados** nas fontes lidas.
- Captura de tela da interface não foi possível (janela sem renderizar); a validação foi por leitura do DOM.
- O Excel não foi aberto no Excel real depois desta mudança: conferir a aba "Rotas".
