// Exemplo de uso do conector CAUC (etapa 5).
//
// Uso:
//   node exemplos/consultar-cauc.js [codigoIbge] [nomeEsperado] [ufEsperada]
//
// Sem argumentos, usa Taua - CE (2313302). O nome e a UF esperados servem
// para CONFERIR a linha do municipio no CSV (alem do codigo IBGE): so o
// codigo 2313302 tem valores padrao (Taua / CE); para os demais codigos a
// conferencia de nome/UF informados fica desligada, mas o CSV ainda e
// conferido internamente (UF coerente com o prefixo do codigo, nome
// preenchido).
//
// Exemplos:
//   node exemplos/consultar-cauc.js
//   node exemplos/consultar-cauc.js 2304400 Fortaleza CE
//
// Sem dependencias externas (usa fetch nativo, Node 18+).

import { buscarSituacaoCauc } from '../src/connectors/cauc/index.js';

const CODIGO_PADRAO = '2313302';
const CONFERENCIAS_PADRAO = {
  2313302: { nomeEsperado: 'Tauá', ufEsperada: 'CE' },
};

const codigoIbge = process.argv[2] ?? CODIGO_PADRAO;
const padrao = CONFERENCIAS_PADRAO[codigoIbge] ?? {};
const nomeEsperado = process.argv[3] ?? padrao.nomeEsperado ?? null;
const ufEsperada = process.argv[4] ?? padrao.ufEsperada ?? null;

try {
  const resultado = await buscarSituacaoCauc(codigoIbge, { nomeEsperado, ufEsperada });
  console.log(JSON.stringify(resultado, null, 2));
} catch (erro) {
  console.error('Erro ao consultar CAUC:', erro.message);
  process.exitCode = 1;
}
