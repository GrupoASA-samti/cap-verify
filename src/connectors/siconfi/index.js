import { buscarPercentualDespesaComPessoal } from './despesaPessoal.js';
import { buscarIndicadoresDividaConsolidada } from './dividaConsolidada.js';

/**
 * Consulta os indicadores fiscais desta etapa para um municipio, via
 * Siconfi/RGF:
 *   - percentualDespesaComPessoal (RGF-Anexo 01)
 *   - percentualDclSobreRcl (RGF-Anexo 02, calculado de linhas brutas)
 *   - percentualDclSobreRclAjustada (RGF-Anexo 02, linha oficial extraida)
 *
 * Os tres sao buscados de forma independente: uma falha ou ambiguidade
 * em um nao impede os outros de serem retornados. Nenhum outro campo do
 * escopo maior do projeto (CAPAG, CAUC, Transferegov, rotas,
 * transferencias correntes) e tratado aqui.
 *
 * @param {string|number} codigoIbge
 */
export async function consultarIndicadoresFiscais(codigoIbge) {
  const [percentualDespesaComPessoal, indicadoresDivida] = await Promise.all([
    buscarPercentualDespesaComPessoal(codigoIbge),
    buscarIndicadoresDividaConsolidada(codigoIbge),
  ]);

  return {
    percentualDespesaComPessoal,
    percentualDclSobreRcl: indicadoresDivida.percentualDclSobreRcl,
    percentualDclSobreRclAjustada: indicadoresDivida.percentualDclSobreRclAjustada,
  };
}

export { buscarPercentualDespesaComPessoal, buscarIndicadoresDividaConsolidada };
