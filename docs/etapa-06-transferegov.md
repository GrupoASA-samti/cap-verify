# Etapa 6 — Transferegov (irregularidades/inadimplências): investigação da fonte

## Status (18/12/2026): consulta **sob demanda** pela tela de acesso livre (ver "Consulta do Registro de Irregularidade")

> **22/12/2026:** a exportação para Excel foi removida; o que este documento diz sobre abas e planilha é histórico.

O texto abaixo, até a atualização de 18/12/2026, é o **registro histórico** da investigação de 06/11/2026 (quando não havia
conector). Continua válido que **não há API ou CSV aberto** com o registro de irregularidades.

Em 06/11/2026 verifiquei o que o Transferegov publica como dados abertos. A
conclusão, abaixo, é que **não existe API ou CSV aberto com
irregularidades/inadimplências por município**. Pelas regras do projeto
(não inventar campos; o que não tiver fonte oficial automatizável fica
pendente, com alternativa manual), **não implementei conector** e deixei o
campo como pendente.

## O que foi verificado

Portal oficial de APIs: `https://api-publica.transferegov.gestao.gov.br`
(o gov.br informa que a maior parte dos serviços de dados abertos migrou para
ele). Li o `openapi.json` de cada uma das 5 APIs:

| API | Endpoints | Tem irregularidade/inadimplência por ente? |
|---|---|---|
| `/discricionarias` (Discricionárias e Legais) | 13: programas, propostas, proponentes, consórcios, propostas canceladas, plano aplicado, metas... | **Não.** Há dados do proponente e das propostas, nada de situação de adimplência. |
| `/parcerias` (Gestão de Parcerias) | 18: programa, proposta, parceria, empenho, ordem de pagamento... | **Não.** Só o campo `sn_utiliza_cauc_na_habilitacao` em `programa` (indica se o programa usa o CAUC na habilitação). |
| `/especiais` (Transferências Especiais) | 24: planos de ação, relatórios de gestão, empenhos... | **Não.** Só `motivo_impedimento_plano_acao` (impedimento de um plano de ação), `valor_impedido_programa` e `prioridade_desbloqueio_empenho`, que são do instrumento, não do município. |
| `/fundoafundo` | 21 | **Não** (busca por inadimplência, irregularidade, impedimento, pendência, CAUC e TCU sem resultado). |
| `/ted` | 15 | **Não** (idem). |

Busca nos campos por: inadimplência, irregularidade, impedimento, pendência,
CAUC, TCU, bloqueio e restrição. Os endpoints antigos em
`api.transferegov.gestao.gov.br` (especiais, fundo a fundo, TED) também não
têm nada do tipo.

## O que existe, mas não é aberto

O Transferegov tem um **registro de inadimplências/irregularidades de entes**
(tipos como Lei de Transparência, determinações judiciais e suspensão de
transferências), mantido dentro do sistema por quem tem acesso. O material
oficial que achei é o tutorial "Inclusão e exclusão de inadimplentes", que
trata de inclusão e exclusão por usuário autenticado — não de publicação em
dados abertos. **Não achei a lista pública, nem campos ou endpoints.**

TCU: os dados abertos do TCU (jurisprudência) e a "Certidão Negativa de Contas
Julgadas Irregulares" funcionam **por nome e CPF/CNPJ**, uma consulta de cada
vez. Não achei dataset ou API de contas irregulares por município. Isso não foi
verificado a fundo: seria preciso ler o portal de dados abertos do TCU.

## O que já temos no projeto sobre isso

O **CAUC** (etapa 5) traz o item **2.1.2** ("Prestação de Contas de Recursos
Federais recebidos anteriormente — Transferegov"), 2.1.1 (SIAFI/Subsistema
Transferências) e 1.2 (precatórios), entre outros. É a forma aberta e oficial
de saber se o município comprovou regularidade nesses requisitos. Ela **não**
traz quantidade de irregularidades, tipo nem data de inclusão — só a data de
validade ou `!`/`Desabilitado`. Por regra do projeto, o CAUC fica em campos
separados e **não** preenche o que seria do Transferegov.

## Atualização (etapa 5 da aplicação web, 07/11/2026)

Continua **sem conector** e o aplicativo **não consulta o Transferegov**. O que mudou: a
aplicação passou a permitir que uma pessoa **registre à mão** o que conferiu no portal
(quatro estados, histórico, controle de versão, aviso de conferência antiga). Sem registro,
o município é "não conferido" (não significa "sem irregularidade"). Esses dados ficam em
`dados/` (fora do Git e dos backups de código) e **o CAUC continua sem preencher nada
disso**. Detalhes em [`app-web-etapa-05.md`](app-web-etapa-05.md).

## Campo pendente

Para o registro consolidado do município:

```json
{
  "irregularidadesTransferegov": {
    "status": "aguardando confirmação da fonte e definição",
    "valor": null,
    "fonte": null,
    "dataColeta": null,
    "urlOrigem": null,
    "motivo": "Nenhuma API ou arquivo aberto do Transferegov publica irregularidades/inadimplências por município (verificado em 06/11/2026).",
    "alternativaManual": "Consulta autenticada no Transferegov (registro de inadimplências) ou o extrato diário do CAUC em cauc.tesouro.gov.br."
  }
}
```

(Este bloco é a proposta; ainda não está em nenhum código.)

## Caminhos possíveis (decisão do usuário)

1. **Manter pendente** e seguir para a próxima etapa (rotas), usando o CAUC como
   indicador complementar já existente.
2. **Transferegov como "histórico de transferências"**: um conector que conte,
   por município, propostas, planos de ação e parcerias nas APIs abertas
   (quantidades, situações e datas desses instrumentos). Isso é outro dado, não
   irregularidade, e teria que ter outro nome de campo.
3. **Investigar o TCU** e/ou os **TCEs estaduais** (por exemplo, o do Ceará)
   para contas julgadas irregulares por ente. Hoje não há fonte confirmada.
4. **Acesso autenticado** ao Transferegov (login do usuário): fora do que um
   conector de dados abertos faz, e eu não digito senhas.

## O que não foi confirmado

- Não vi o conteúdo da tela de consulta pública do Transferegov, só a
  documentação e as APIs. Pode existir uma consulta pública na interface que
  não aparece como API.
- Não li o portal de dados abertos do TCU.
- O `/discricionarias` tem endpoints cujos campos eu só listei por nome, sem
  consultar dados reais, porque nenhum tem relação com o tema.

## Consulta do Registro de Irregularidade (18/12/2026, autorizada pelo usuário)

**Fonte:** a tela pública "Consultar Registro de Irregularidades" (gov.br → Transferegov → Acesso livre). Não é API: o conector
(`src/connectors/transferegov-irregularidades/`), que roda no servidor local, percorre a mesma tela. O registro **manual**
(etapa 5 da aplicação web) continua separado e sem mudança.

**Cookies e credenciais (exceção aceita pelo usuário em 18/12/2026, só para esta consulta pública):**

| Usa | Não usa |
|---|---|
| Cookies de sessão **criados pelo próprio site** durante a consulta (a tela não funciona sem devolvê-los) | Cookies do navegador da pessoa |
| O acesso **genérico de convidado** que já vem no link público (`Usr=guest&Pwd=guest`, igual para qualquer um) | Conta ou senha pessoal |

Os cookies ficam **só em memória**, separados por host, são descartados ao fim de cada consulta e **não são reaproveitados** na
seguinte. **Os cookies e o `Referer` enviado não são gravados em log, arquivo ou cache** pelo aplicativo, e não aparecem no
resultado; o conector não importa módulo de disco, registro ou cache. Ressalvas: o link público em si está escrito no
código-fonte e nesta documentação e aparece na tela como fonte; e isto vale para o **código do aplicativo**, não para registros
do site do governo, da rede ou de programas de segurança do computador.

**Na tela (desde 21/12/2026, a pedido do usuário):** a consulta **acompanha a consulta do município** (avulsa ou em lote), sem
outro clique. Ver "Integração ao fluxo" abaixo. O resultado **não é salvo em disco** (fora a planilha que a pessoa exporta) **e não preenche a
conferência manual**. Rota: `GET /api/transferegov-irregularidades?codigo=<IBGE>` (`&novo=1` ignora o resultado recente).

(Até o candidato 0.4.1 era um botão no resultado de um município, só no clique e fora do lote.)

**Destinos permitidos** (`origem-oficial.js`): só `https`, porta padrão, host e caminho exatos:

| Host | Caminhos |
|---|---|
| `discricionarias.transferegov.sistema.gov.br` | `/voluntarias/`, `/voluntarias/ForwardAction.do`, `/voluntarias/irregularidadeTribunal/listarIrreguralidadeTribunal.jsf` |
| `idp.transferegov.sistema.gov.br` | `/idp/` (provedor de identidade do próprio Transferegov, por onde o acesso livre passa) |

Redirecionamentos e formulários automáticos são seguidos só depois de validar cada destino.

**`Referer`: o servidor do aplicativo o envia, porque o site exige.** O provedor de identidade **recusa (401)** o pedido sem o
cabeçalho `Referer` completo da página anterior (só a origem também dá 401). O site declara
`Referrer-Policy: no-referrer-when-downgrade`, isto é, um navegador envia esse mesmo cabeçalho. O valor é sempre o endereço da
página oficial anterior da própria consulta (o primeiro pedido vai sem ele; em redirecionamento ele não muda), pode incluir os
parâmetros de convidado do link público e só vai para os dois hosts acima.

**Como o município é pesquisado:** UF e município nos filtros da própria tela (nome do IBGE comparado sem acentos; precisa haver
exatamente um). **A tela às vezes ignora o filtro de município** e devolve a UF inteira (na primeira tentativa, em 6 de 13 consultas de Sousa em 18/12/2026);
o conector confere todas as linhas, repete a busca até 3 vezes e, se não confirmar, responde `indisponivel`.

**Datas:** "Data do Registro" é a coluna da lista (nos 10 registros de Sousa coincidiu com a data de publicação do ato, e **em
alguns não** com o evento "Inclusão": 24/07/2020 contra 11/11/2025, por exemplo). As datas de inclusão, inadimplência e exclusão
vêm do "Quadro de Eventos" de cada registro, como **datas em que foram registradas**, nunca como início ou fim da dívida. O
detalhe só é aceito se trouxer o mesmo CNPJ e a mesma data de publicação da linha. Relator e interessados não são lidos.

**Medições em Sousa-PB (2516201), 18/12/2026:** 10 registros com todas as datas em **22,5 s e 20,1 s**; limite do conector: 30 s.
CNPJs conferidos na API aberta de proponentes: Prefeitura `08.999.674/0001-53` e Fundo Municipal de Saúde
`05.626.697/0001-24`. A busca por CNPJ deu 10 registros para a Prefeitura e nenhum para o Fundo, a Fundação de Cultura e o
Procon, o mesmo total da busca por município.

**Limites:**
- "Nenhum registro encontrado" significa só isso; **nunca** "regular".
- Lê só a primeira página (15 registros); com mais, o bloco fica `parcial` e informa o total.
- Cada registro custa cerca de 1,4 s: município com muitos registros pode sair `parcial`, sem parte das datas.
- Depende da estrutura da tela; se ela mudar, a resposta é `indisponivel`.
- Só **um município real** foi conferido (Sousa). Não testados: município sem nenhum registro no site real, mais de 15 registros,
  outros estados, nomes com grafia diferente entre IBGE e Transferegov.

**Testes:** `tests/unitarios/transferegov-irregularidades.test.js` (simulados, dados fictícios): inclui o `Referer` enviado em
cada passo, a ausência de cookie ou credencial da pessoa, o descarte dos cookies entre consultas, cookies e `Referer` fora do
console e do resultado (inclusive em falha) e o conector fora do lote, do Excel, do disco e do cache.

**Estado no registro da mudança (18/12/2026):** **27 de 27** testes direcionados aprovados
(`transferegov-irregularidades.test.js` e `sem-telemetria.test.js`, sem chamadas reais). A **suíte completa não foi executada**.
A validação com o site real cobriu **apenas Sousa-PB**.

## Integração ao fluxo (21/12/2026)

**Quando consulta:** só quando a pessoa clica em "Consultar" (um município) ou em "Consultar selecionados" (lote de até 30).
Abrir a página, buscar ou selecionar **não consulta nada**.

**Limite (`src/app/irregularidades-fila.js`), escolhido para não sobrecarregar a tela pública:**

| Regra | Valor |
|---|---|
| Consultas ao mesmo tempo no aplicativo | **1** (lote e avulsas na mesma fila) |
| Pausa entre uma e outra | 3 s |
| Municípios por lote | 30 (o limite que o lote já tinha) |
| Reaproveitamento em memória de resultado `ok`/`parcial` | 15 min; falha nunca |
| Parada por falhas | 3 seguidas: o resto do lote sai "não consultado" |

Cada consulta leva cerca de 20 s (Sousa) e no máximo 30 s: **um lote de 30 pode levar de 10 a 17 minutos** no Transferegov. As
quatro fontes e a exportação **não esperam** por ele. O pedido de um município avulso passa à frente do lote. "Cancelar lote"
tira da fila o que ainda não começou; um lote novo faz o mesmo com o anterior. Os limites valem **por computador**: várias
instalações na mesma rede somam.

**Resumo (`src/app/irregularidades-resumo.js`):** só "Inadimplente" (em aberto) e "Inadimplência Excluída" são classificadas; outra
situação aparece pelo nome. As datas vêm do evento correspondente (em aberto: a mais antiga entre os registros, pelo evento
"Inadimplente" mais recente de cada um; excluídas: a última exclusão), **nunca da "Data do Registro"**. Sem registros, o texto diz
que isso **não significa que o município esteja regular**. Com mais registros que os 15 lidos, o texto começa por "Nos N registros
lidos, de T". Registros de mais de um CNPJ geram aviso (podem não ser da prefeitura).

**Onde aparece:** resultado do município (resumo e "Ver registros do Transferegov"), coluna "Transferegov (consulta)" do lote, lista
de municípios selecionados e topo da conferência manual.

**Não testado com o site real:** o lote, a fila e a parada por falhas (só com consultas simuladas); nenhuma chamada real foi feita
nesta mudança.

### Na planilha (21/12/2026)

A exportação do lote leva o que a consulta tinha **na hora da exportação**, sem consultar de novo:

- **"Transferegov (consulta)"**, uma linha por município: situação da consulta (`consulta completa`, `PARCIAL`, `INDISPONÍVEL`,
  `NÃO CONSULTADO`), registros lidos e total do site, em aberto e a data mais antiga do evento "Inadimplente", excluídos e a data mais
  recente do evento "Inadimplência Excluída", outras situações, CNPJs, avisos, coleta e URL.
- **"Transferegov registros"**, uma linha por registro lido (`EM ABERTO`, `EXCLUÍDA`, `OUTRA SITUAÇÃO`), com as datas dos eventos. A
  "Data do Registro" aparece com o aviso de que não é o início da dívida.
- **Resumo:** 6 colunas com o mesmo conteúdo resumido.

Contagem sem leitura segura fica **vazia** (um zero só aparece quando todos os registros foram lidos e há outros grupos). "Nenhum
registro encontrado" vem com o aviso de que **não comprova regularidade**. Município na fila, em consulta ou cancelado sai como
`NÃO CONSULTADO` com o motivo, e a tela pergunta antes de exportar assim. Uma consulta avulsa bem-sucedida atualiza o lote que tem o
município; uma falha nunca substitui o que já havia. Limite: o resultado vive na memória do aplicativo, junto com o lote.

## Texto quando não há registros (0.8.3, 23/12/2026, pedido do usuário)

Consulta completa sem registros mostra **"SICONV OK — ausência de registros não comprova regularidade"**, com o aviso completo no
resultado. Consulta parcial, falha ou não feita nunca mostram OK.
