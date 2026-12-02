# Etapa 2 — Conector IBGE (localidades + população estimada)

## O que foi implementado

Um conector JavaScript (Node.js, módulos ES nativos) que consulta, para um
código IBGE de município:

1. **Nome, UF e código IBGE** — via API de Localidades do IBGE.
2. **População estimada mais recente**, com ano e data de referência — via
   API de Agregados/SIDRA do IBGE (tabela 6579 — Estimativas de População).

Cada bloco de dado retornado carrega `fonte`, `dataColeta` (timestamp ISO de
quando a consulta foi feita) e `urlOrigem` (URL exata chamada), para
rastreabilidade.

## O que **não** foi implementado (por decisão explícita)

- Siconfi (RREO/RGF), CAUC, CAPAG, Transferegov, rotas, banco de dados,
  agendador e exportação para Excel — ficam para as próprias etapas.
- **Percentual de transferências correntes (IBGE Cidades, Panorama)** —
  continua **pendente**. Não foi inspecionado, não foi automatizado, e
  nenhuma fórmula foi presumida em seu lugar. *(Atualização de 07/11/2026: este é o
  **item A** de **duas** pendências distintas do IBGE; o **item B**, "Percentual das
  receitas oriundas de fontes externas", foi registrado à parte e não é tratado como
  equivalente. Ver `docs/pendencias-indicadores-ibge.md`.)* *(**Atualização de 14/11/2026:** o
  **item A foi implementado**, calculado a partir de componentes oficiais de 2025: ver
  `docs/indicador-a-transferencias-correntes.md`. O texto e o JSON abaixo são o registro histórico da
  etapa 2, quando o campo ainda estava pendente; o formato atual do campo é o descrito nesse documento.
  O item B segue pendente.)* O registro consolidado
  (`consultarMunicipio`) inclui esse campo apenas com:
  ```json
  {
    "status": "aguardando confirmação da fonte e definição",
    "valor": null,
    "fonte": null,
    "dataColeta": null,
    "urlOrigem": null
  }
  ```

## Fontes e endpoints usados

| Dado | Endpoint | Observação |
|---|---|---|
| Município/UF/código IBGE | `GET https://servicodados.ibge.gov.br/api/v1/localidades/municipios/{codigo}` | API pública, sem chave |
| População estimada | `GET https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos` (descobre o ano mais recente) seguido de `GET .../periodos/{ano}/variaveis/allxp?localidades=N6[{codigo}]` | API pública, sem chave |

**Desde 01/12/2026** (a pedido do usuário), toda requisição do conector IBGE passa por
`src/connectors/ibge/origem-oficial.js`: só `https`, host exato `servicodados.ibge.gov.br`, porta padrão, sem
credenciais, caminhos só de `/api/v1/localidades/`, `/api/v3/agregados/6579/` e `/api/v1/pesquisas/21/`;
redirecionamentos manuais, cada destino validado antes da requisição seguinte (máx. 3). Fora da regra = erro com o
motivo, sem requisição ao destino. **Não executado contra o IBGE real** (só testes simulados). Detalhes em
`docs/kit-lgpd-produto.md` (Fase 7).

O conector **não** fixa o ano da estimativa no código: ele consulta
`/periodos` primeiro e usa o maior ano retornado, para continuar funcionando
quando o IBGE publicar novas estimativas.

## Sobre a "data de referência" da população

A API do agregado 6579 devolve o **ano** da estimativa, mas não devolve uma
data completa. O IBGE divulga, em seus próprios releases anuais, que as
estimativas municipais de população têm sempre data de referência em **1º
de julho** do ano da estimativa (convenção documentada, por exemplo, nos
releases da Agência IBGE de Notícias sobre estimativas populacionais).

Por isso, o conector monta `dataReferencia` como `"01/07/{ano}"`, mas inclui
também o campo `dataReferenciaObservacao`, deixando explícito que essa é uma
convenção metodológica conhecida do IBGE — não um valor literalmente
devolvido pela API. Se essa convenção mudar ou você preferir tratá-la de
outra forma, isso está isolado em um único lugar do código
(`src/connectors/ibge/populacao.js`).

## Como rodar

Requisitos: Node.js 18 ou superior (usa `fetch` nativo — nenhuma dependência
externa foi instalada).

```bash
node exemplos/consultar-municipio.js 2313302
```

Se nenhum código IBGE for passado como argumento, o exemplo usa Tauá — CE
(`2313302`), o município citado no escopo original do projeto.

Saída esperada (estrutura, valores variam a cada consulta):

```json
{
  "municipio": {
    "nome": "Tauá",
    "uf": { "sigla": "CE", "nome": "Ceará" },
    "codigoIbge": "2313302",
    "fonte": "IBGE - API de Localidades",
    "dataColeta": "2026-09-26T12:00:00.000Z",
    "urlOrigem": "https://servicodados.ibge.gov.br/api/v1/localidades/municipios/2313302"
  },
  "populacao": {
    "valor": 0,
    "ano": 0,
    "dataReferencia": "01/07/0000",
    "dataReferenciaObservacao": "Data de referencia de 1o de julho e a convencao metodologica do IBGE ...",
    "fonte": "IBGE - SIDRA, tabela 6579 (Estimativas de Populacao)",
    "dataColeta": "2026-09-26T12:00:00.000Z",
    "urlOrigem": "https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos/0000/variaveis/allxp?localidades=N6[2313302]"
  },
  "indicadores": {
    "percentualTransferenciasCorrentes": {
      "status": "aguardando confirmação da fonte e definição",
      "valor": null,
      "fonte": null,
      "dataColeta": null,
      "urlOrigem": null
    }
  }
}
```

## Estrutura de arquivos criada nesta etapa

```
src/connectors/ibge/
  localidades.js   — nome, UF, código IBGE
  populacao.js     — população estimada, ano, data de referência
  index.js         — junta os dois + mantém o campo pendente
exemplos/
  consultar-municipio.js — script de demonstração
docs/
  etapa-02-ibge.md — este documento
```

## Backup desta etapa

Uma cópia recuperável do estado desta etapa foi salva em
`backups/etapa-02-ibge/` (mesma estrutura de arquivos acima). Backups de
etapas anteriores, se existirem, não são sobrescritos por este.

## Sobre controle de versão (Git)

Não foi feito nenhum commit Git nesta etapa. Esta sessão só tem acesso a
ferramentas de leitura/escrita de arquivos no seu computador — não a
execução de comandos (como `git`). Se você quiser versionar com Git, isso
precisa ser feito manualmente (ou você pode pedir para eu gerar os arquivos
e te indicar os comandos, mas a execução ficaria por sua conta). O backup em
`backups/etapa-02-ibge/` cumpre o papel de snapshot recuperável por enquanto.
