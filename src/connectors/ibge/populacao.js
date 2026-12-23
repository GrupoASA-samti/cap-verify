/**
 * Conector: IBGE - Estimativas de Populacao (SIDRA, agregado 6579)
 * Documentacao oficial: https://servicodados.ibge.gov.br/api/docs/agregados?versao=3
 *
 * IMPORTANTE sobre a "data de referencia":
 * A API do agregado 6579 retorna o ANO da estimativa, mas nao devolve uma
 * data de referencia dentro do dia. O IBGE publica, em seus proprios
 * releases anuais (ex.: agenciadenoticias.ibge.gov.br), que as estimativas
 * municipais de populacao tem SEMPRE data de referencia em 1o de julho do
 * ano da estimativa. Esse conector documenta essa convencao no proprio
 * dado retornado (campo `dataReferenciaObservacao`), para deixar claro que
 * "01/07/{ano}" e uma convencao metodologica conhecida do IBGE, e nao um
 * campo que a API tenha devolvido literalmente.
 */

import { buscarNaOrigemOficial } from './origem-oficial.js';

const AGREGADO = '6579'; // Estimativas de populacao (tabela SIDRA 6579)
const BASE_URL = 'https://servicodados.ibge.gov.br/api/v3/agregados';
const NIVEL_MUNICIPIO = 'N6';

/**
 * Descobre o periodo (ano) mais recente disponivel para o agregado 6579,
 * em vez de supor um ano fixo no codigo.
 */
async function buscarUltimoPeriodoDisponivel() {
  const url = `${BASE_URL}/${AGREGADO}/periodos`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar os periodos disponiveis do agregado ${AGREGADO} ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const periodos = await resposta.json();

  if (!Array.isArray(periodos)) {
    throw new Error(`A API de periodos do agregado ${AGREGADO} respondeu em formato inesperado.`);
  }

  if (periodos.length === 0) {
    throw new Error(`A API de periodos do agregado ${AGREGADO} nao retornou nenhum periodo.`);
  }

  // Nao supomos que o array venha ordenado: pegamos o maior id numerico.
  const maisRecente = periodos.reduce((maior, atual) =>
    Number(atual.id) > Number(maior.id) ? atual : maior
  );

  return String(maisRecente.id);
}

/**
 * Busca a populacao estimada mais recente de um municipio.
 *
 * @param {string|number} codigoIbge
 * @returns {Promise<{
 *   valor: number,
 *   ano: number,
 *   dataReferencia: string,
 *   dataReferenciaObservacao: string,
 *   fonte: string,
 *   dataColeta: string,
 *   urlOrigem: string
 * }>}
 */
export async function buscarPopulacaoEstimada(codigoIbge) {
  const ano = await buscarUltimoPeriodoDisponivel();

  const url =
    `${BASE_URL}/${AGREGADO}/periodos/${ano}/variaveis/allxp` +
    `?localidades=${NIVEL_MUNICIPIO}[${codigoIbge}]`;

  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar a populacao estimada do municipio ${codigoIbge} para ${ano} ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const dados = await resposta.json();
  // Lista vazia = sem dado; lista com outra estrutura dentro = formato inesperado.
  if (!Array.isArray(dados) || (dados.length > 0 && !Array.isArray(dados[0]?.resultados?.[0]?.series))) {
    throw new Error(`A API do IBGE respondeu a populacao do municipio ${codigoIbge} em formato inesperado. URL: ${url}`);
  }
  const serie = dados?.[0]?.resultados?.[0]?.series?.[0]?.serie;

  if (!serie || serie[ano] === undefined) {
    throw new Error(
      `A API do IBGE nao retornou populacao estimada para o municipio ${codigoIbge} em ${ano}. ` +
        `Verifique manualmente em ${url}`
    );
  }

  const valorBruto = serie[ano];

  if (valorBruto === '...' || valorBruto === '-' || valorBruto === null) {
    throw new Error(
      `A API do IBGE marcou a populacao do municipio ${codigoIbge} em ${ano} como indisponivel ` +
        `("${valorBruto}"). Verifique manualmente em ${url}`
    );
  }

  return {
    valor: Number(valorBruto),
    ano: Number(ano),
    dataReferencia: `01/07/${ano}`,
    dataReferenciaObservacao:
      'Data de referencia de 1o de julho e a convencao metodologica do IBGE para suas ' +
      'estimativas anuais de populacao municipal, nao um campo devolvido pela API.',
    fonte: 'IBGE - SIDRA, tabela 6579 (Estimativas de Populacao)',
    dataColeta: new Date().toISOString(),
    urlOrigem: url,
  };
}
