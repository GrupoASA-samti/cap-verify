// Exemplo de uso do conector CAPAG (etapa 4).
//
// Uso:
//   node exemplos/consultar-capag.js [codigoIbge] [nomeEsperado] [ufEsperada]
//
// Sem argumentos, usa Taua - CE (2313302). O nome e a UF esperados servem
// para CONFERIR a linha do municipio encontrada na planilha (alem do codigo
// IBGE): se nao forem informados, so o codigo 2313302 tem valores padrao
// (Taua / CE, os mesmos retornados pelo conector IBGE); para os demais
// codigos a conferencia de nome/UF informados fica desligada, mas a
// planilha ainda e conferida internamente (UF coerente com o prefixo do
// codigo, nome preenchido).
//
// Exemplos:
//   node exemplos/consultar-capag.js
//   node exemplos/consultar-capag.js 2304400 Fortaleza CE
//
// NAO EXECUTADO por mim. Dependencias: npm.cmd install (read-excel-file).

import { buscarClassificacaoCapag } from '../src/connectors/capag/index.js';

const CODIGO_PADRAO = '2313302';
const CONFERENCIAS_PADRAO = {
  2313302: { nomeEsperado: 'Tauá', ufEsperada: 'CE' },
};

const codigoIbge = process.argv[2] ?? CODIGO_PADRAO;
const padrao = CONFERENCIAS_PADRAO[codigoIbge] ?? {};
const nomeEsperado = process.argv[3] ?? padrao.nomeEsperado ?? null;
const ufEsperada = process.argv[4] ?? padrao.ufEsperada ?? null;

try {
  const resultado = await buscarClassificacaoCapag(codigoIbge, { nomeEsperado, ufEsperada });
  console.log(JSON.stringify(resultado, null, 2));
} catch (erro) {
  console.error('Erro ao consultar CAPAG:', erro.message);
  process.exitCode = 1;
}
