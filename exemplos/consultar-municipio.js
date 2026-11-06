// Exemplo de uso do conector IBGE (etapa 2).
//
// Uso:
//   node exemplos/consultar-municipio.js [codigoIbge]
//
// Se nenhum codigo for informado, usa Taua - CE (2313302), o municipio
// citado no exemplo original do escopo do projeto.

import { consultarMunicipio } from '../src/connectors/ibge/index.js';

const codigoIbge = process.argv[2] ?? '2313302';

try {
  const resultado = await consultarMunicipio(codigoIbge);
  console.log(JSON.stringify(resultado, null, 2));
} catch (erro) {
  console.error('Erro ao consultar municipio:', erro.message);
  process.exitCode = 1;
}
