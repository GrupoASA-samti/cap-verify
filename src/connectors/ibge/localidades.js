/**
 * Conector: IBGE - API de Localidades
 * Documentacao oficial: https://servicodados.ibge.gov.br/api/docs/localidades
 *
 * Responsavel apenas por nome do municipio, UF e codigo IBGE (7 digitos).
 * Nao calcula, nao deriva e nao completa nada: repassa exatamente o que
 * a API retorna, com metadados de origem para auditoria.
 */

import { buscarNaOrigemOficial } from './origem-oficial.js';

const BASE_URL = 'https://servicodados.ibge.gov.br/api/v1/localidades';

/**
 * Extrai a UF de um objeto de municipio retornado pela API de Localidades.
 * A API mantem dois caminhos redundantes para a UF (hierarquia atual via
 * regiao-imediata/regiao-intermediaria, e hierarquia legada via
 * microrregiao/mesorregiao). Tentamos o caminho atual primeiro.
 */
function extrairUF(municipio) {
  const ufAtual = municipio?.['regiao-imediata']?.['regiao-intermediaria']?.UF;
  const ufLegado = municipio?.microrregiao?.mesorregiao?.UF;
  return ufAtual ?? ufLegado ?? null;
}

/**
 * Busca um municipio especifico pelo codigo IBGE (7 digitos).
 *
 * @param {string|number} codigoIbge
 * @returns {Promise<{
 *   nome: string,
 *   uf: { sigla: string, nome: string },
 *   codigoIbge: string,
 *   fonte: string,
 *   dataColeta: string,
 *   urlOrigem: string
 * }>}
 */
export async function buscarMunicipioPorCodigo(codigoIbge) {
  const url = `${BASE_URL}/municipios/${codigoIbge}`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar o municipio ${codigoIbge} na API de Localidades do IBGE ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const dados = await resposta.json();
  const uf = extrairUF(dados);

  if (!uf) {
    throw new Error(
      `Nao foi possivel identificar a UF do municipio ${codigoIbge} na resposta da API do IBGE. ` +
        `A estrutura da resposta pode ter mudado - verifique manualmente em ${url}`
    );
  }

  return {
    nome: dados.nome,
    uf: { sigla: uf.sigla, nome: uf.nome },
    codigoIbge: String(dados.id),
    fonte: 'IBGE - API de Localidades',
    dataColeta: new Date().toISOString(),
    urlOrigem: url,
  };
}

/**
 * Lista os municipios de uma UF, ou do Brasil inteiro se a UF for omitida.
 * Util para popular a base antes de consultar cada municipio individualmente.
 *
 * @param {string} [uf] Sigla da UF, ex.: "CE". Se omitido, lista o Brasil inteiro.
 */
export async function listarMunicipios(uf) {
  const url = uf ? `${BASE_URL}/estados/${uf}/municipios` : `${BASE_URL}/municipios`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao listar municipios${uf ? ` da UF ${uf}` : ''} na API de Localidades do IBGE ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const dados = await resposta.json();
  if (!Array.isArray(dados) || !dados.every(Boolean)) {
    throw new Error(`Resposta da API de Localidades do IBGE em formato inesperado (sem a lista de municipios). URL: ${url}`);
  }
  const dataColeta = new Date().toISOString();

  return dados.map((municipio) => {
    const uf = extrairUF(municipio);
    return {
      nome: municipio.nome,
      uf: uf ? { sigla: uf.sigla, nome: uf.nome } : null,
      codigoIbge: String(municipio.id),
      fonte: 'IBGE - API de Localidades',
      dataColeta,
      urlOrigem: url,
    };
  });
}
