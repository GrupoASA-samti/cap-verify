# Etapa 6 — Transferegov (irregularidades/inadimplências): investigação da fonte

## Status: **sem conector.** Nenhuma fonte aberta confirmada para o campo.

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
