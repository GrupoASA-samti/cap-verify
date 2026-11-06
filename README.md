# Consulta de dados de prefeituras brasileiras

Aplicação em Node.js para reunir dados públicos de prefeituras brasileiras
e, futuramente, exportá-los para Excel.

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

- **Etapa 6** — Transferegov: **sem conector.** Investiguei as 5 APIs abertas
  do Transferegov e nenhuma publica irregularidades/inadimplências por
  município; o campo fica pendente. Veja
  [`docs/etapa-06-transferegov.md`](docs/etapa-06-transferegov.md).

Ainda não implementados: Transferegov (campo pendente), rotas, banco de dados,
agendador e exportação para Excel.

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
