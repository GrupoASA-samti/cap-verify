import { buscarMunicipioPorCodigo, listarMunicipios } from './localidades.js';
import { buscarPopulacaoEstimada } from './populacao.js';
import { buscarTransferenciasCorrentes } from './transferencias-correntes.js';

/**
 * Monta o registro consolidado de um municipio (Localidades + Populacao + indicador A).
 * Os demais campos do escopo maior (Siconfi, CAUC, CAPAG, Transferegov, rotas) NAO existem neste
 * conector e nao devem ser adicionados aqui.
 *
 * Indicador A ("Transferencias correntes (Percentual em relacao as receitas correntes brutas
 * realizadas)"): CALCULADO a partir de dois componentes oficiais do IBGE para 2025 (ver
 * transferencias-correntes.js). Se faltar dado, vem "indisponivel" com o motivo; nunca usa outro ano
 * e nunca falha a consulta inteira do municipio.
 *
 * Indicador B ("Percentual das receitas oriundas de fontes externas"): continua PENDENTE e
 * independente do A. Nao ha campo para ele aqui e nada preenche o B com o valor do A.
 *
 * @param {string|number} codigoIbge
 */
export async function consultarMunicipio(codigoIbge) {
  const [municipio, populacao, transferenciasCorrentes] = await Promise.all([
    buscarMunicipioPorCodigo(codigoIbge),
    buscarPopulacaoEstimada(codigoIbge),
    buscarTransferenciasCorrentes(codigoIbge), // nunca lanca por dado ausente/invalido
  ]);

  return {
    municipio,
    populacao,
    indicadores: {
      percentualTransferenciasCorrentes: transferenciasCorrentes,
    },
  };
}

export { buscarMunicipioPorCodigo, listarMunicipios, buscarPopulacaoEstimada, buscarTransferenciasCorrentes };
