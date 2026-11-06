import { buscarMunicipioPorCodigo, listarMunicipios } from './localidades.js';
import { buscarPopulacaoEstimada } from './populacao.js';

/**
 * Monta o registro consolidado de um municipio para a ETAPA 2 do projeto
 * (Localidades + Populacao). Os demais campos do escopo maior (Siconfi,
 * CAUC, CAPAG, Transferegov, rotas) ainda NAO existem neste conector e
 * nao devem ser adicionados aqui ate suas proprias etapas de implementacao.
 *
 * O indicador de "percentual de transferencias correntes" (IBGE Cidades,
 * Panorama) permanece PENDENTE por decisao explicita: nao foi inspecionado,
 * nao foi automatizado, e nenhuma formula foi presumida em seu lugar.
 *
 * @param {string|number} codigoIbge
 */
export async function consultarMunicipio(codigoIbge) {
  const [municipio, populacao] = await Promise.all([
    buscarMunicipioPorCodigo(codigoIbge),
    buscarPopulacaoEstimada(codigoIbge),
  ]);

  return {
    municipio,
    populacao,
    indicadores: {
      percentualTransferenciasCorrentes: {
        status: 'aguardando confirmação da fonte e definição',
        valor: null,
        fonte: null,
        dataColeta: null,
        urlOrigem: null,
      },
    },
  };
}

export { buscarMunicipioPorCodigo, listarMunicipios, buscarPopulacaoEstimada };
