// Exemplo de uso do conector Siconfi (etapa 3).
//
// Uso:
//   node exemplos/consultar-indicadores-fiscais.js [codigoIbge]
//
// Se nenhum codigo for informado, usa Taua - CE (2313302), o mesmo
// municipio usado no exemplo do conector IBGE.
//
// Independente deste conector: nao importa nada de src/connectors/ibge.

import { consultarIndicadoresFiscais } from '../src/connectors/siconfi/index.js';

const codigoIbge = process.argv[2] ?? '2313302';

try {
  const resultado = await consultarIndicadoresFiscais(codigoIbge);
  console.log(JSON.stringify(resultado, null, 2));
} catch (erro) {
  console.error('Erro ao consultar indicadores fiscais:', erro.message);
  process.exitCode = 1;
}
