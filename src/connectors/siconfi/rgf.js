/**
 * Conector: Siconfi - Relatorio de Gestao Fiscal (RGF), acesso cru
 * Documentacao oficial: https://apidatalake.tesouro.gov.br/docs/siconfi/
 *
 * Este modulo so sabe buscar as linhas cruas de um anexo do RGF para um
 * municipio. NAO interpreta nem calcula nada - a extracao de cada
 * indicador fica em despesaPessoal.js e dividaConsolidada.js.
 *
 * Parametros usados na chamada (confirmados na documentacao oficial e
 * em exemplos publicos de uso da API):
 *   an_exercicio          ano do exercicio
 *   in_periodicidade      "Q" (quadrimestral) ou "S" (semestral)
 *   nr_periodo            numero do periodo (1-3 para Q, 1-2 para S)
 *   co_tipo_demonstrativo "RGF" (nao "RGF Simplificado", que e so o Anexo 06)
 *   no_anexo              "RGF-Anexo 01" ou "RGF-Anexo 02"
 *   co_poder              "E" (Executivo)
 *   id_ente               codigo IBGE do municipio
 *
 * co_esfera foi OMITIDO de proposito: a propria documentacao da API
 * (pacote R "tesouror", que documenta a API oficial) descreve esse
 * parametro como opcional e alerta que uma chamada filtrada por esfera
 * pode retornar vazio para um ente especifico - nesse caso a orientacao
 * e omitir o parametro, o que fizemos aqui desde o inicio.
 *
 * co_poder="E" foi escolhido porque, segundo o Guia de Implementacao de
 * Anexos do Siconfi (exercicio 2026) para Municipios, apenas o Poder
 * Executivo publica a Tabela 1.0 (RGF-Anexo 01) e a Tabela 2.0 (RGF-Anexo
 * 02) completas. Os "Demais Poderes" do municipio so publicam uma versao
 * reduzida do Anexo 01 (Tabela 1.1/1.2), sem o Anexo 02 (divida). Como os
 * dois indicadores desta etapa (despesa com pessoal e DCL/RCL) sao os do
 * Executivo, fixamos co_poder="E".
 *
 * IMPORTANTE: nenhuma chamada feita por este modulo foi executada de
 * fato (sem acesso a rede neste ambiente). A estrutura dos parametros e
 * da resposta (envelope "items", conforme a paginacao ORDS usada pela
 * API) esta documentada publicamente, mas o comportamento real deve ser
 * confirmado na primeira execucao.
 */

import { buscarNaOrigemOficial } from './origem-oficial.js';

const BASE_URL = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf';
const CO_PODER_EXECUTIVO = 'E';
const CO_TIPO_DEMONSTRATIVO = 'RGF';

/**
 * Busca as linhas cruas de um anexo do RGF para um municipio, em um
 * exercicio/periodo especificos. Nao decide qual periodo usar - isso e
 * responsabilidade de buscarRgfMaisRecente.
 *
 * @param {object} params
 * @param {string|number} params.idEnte Codigo IBGE do municipio
 * @param {string} params.noAnexo "RGF-Anexo 01" ou "RGF-Anexo 02"
 * @param {number} params.anExercicio
 * @param {"Q"|"S"} params.inPeriodicidade
 * @param {number} params.nrPeriodo
 * @returns {Promise<{linhas: object[], url: string}>}
 */
async function buscarAnexoRgf({ idEnte, noAnexo, anExercicio, inPeriodicidade, nrPeriodo }) {
  const parametros = new URLSearchParams({
    an_exercicio: String(anExercicio),
    in_periodicidade: inPeriodicidade,
    nr_periodo: String(nrPeriodo),
    co_tipo_demonstrativo: CO_TIPO_DEMONSTRATIVO,
    no_anexo: noAnexo,
    co_poder: CO_PODER_EXECUTIVO,
    id_ente: String(idEnte),
  });

  const url = `${BASE_URL}?${parametros.toString()}`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar ${noAnexo} do RGF para o ente ${idEnte} ` +
        `(exercicio ${anExercicio}, periodo ${nrPeriodo}/${inPeriodicidade}) ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  let corpo = null;
  try {
    corpo = await resposta.json();
  } catch (erro) {
    if (erro?.name !== 'SyntaxError') throw erro; // falha de rede ou tempo no meio da leitura nao e formato
  }
  // So uma lista em "items" e resposta valida (vazia = sem registros). Sem ela, a resposta nao diz nada sobre o relatorio.
  if (!Array.isArray(corpo?.items)) {
    throw new Error(
      `Resposta do Siconfi em formato inesperado (sem a lista "items") em ${noAnexo}, ` +
        `exercicio ${anExercicio}, periodo ${nrPeriodo}/${inPeriodicidade}. URL: ${url}`
    );
  }

  // A API do Siconfi usa paginacao ORDS: o resultado vem dentro de
  // "items". Se "hasMore" vier true, ha mais paginas do que a pagina
  // default trouxe - nao implementamos paginacao aqui porque uma
  // consulta de um unico municipio/anexo/periodo nao deve, na pratica,
  // aproximar-se do tamanho de pagina default da API (5000 linhas).
  // Se isso um dia acontecer, o sintoma sera um valor "indisponivel"
  // inesperado, e o campo linhasCandidatas ajudara a diagnosticar.
  const linhas = corpo.items;

  return { linhas, url };
}

/**
 * Gera candidatos de (exercicio, periodicidade, periodo) a partir do
 * mais recente plausivel, andando para tras. Nao e uma afirmacao de
 * qual periodo esta correto - e so a ordem de tentativa. O periodo
 * usado de fato e sempre o primeiro que a propria API confirmar ter
 * dados (resposta nao vazia).
 */
function* gerarCandidatosDePeriodo(anoReferencia) {
  const periodicidades = ['Q', 'S'];
  const periodosPorPeriodicidade = { Q: [3, 2, 1], S: [2, 1] };
  const anosParaTentar = [anoReferencia, anoReferencia - 1, anoReferencia - 2];

  for (const periodicidade of periodicidades) {
    for (const ano of anosParaTentar) {
      for (const periodo of periodosPorPeriodicidade[periodicidade]) {
        yield { anExercicio: ano, inPeriodicidade: periodicidade, nrPeriodo: periodo };
      }
    }
  }
}

/**
 * Busca o RGF mais recente com dados publicados para um municipio e
 * anexo, tentando candidatos de periodo ate encontrar uma resposta nao
 * vazia. Para na primeira resposta com dados - esse e o "periodo
 * efetivamente retornado pela fonte" que e preservado no resultado.
 *
 * @param {string|number} idEnte
 * @param {string} noAnexo
 * @param {number} [anoReferencia] Ano a partir do qual comecar a
 *   tentar. Default: ano corrente no momento da execucao.
 * @returns {Promise<{linhas: object[], url: string, periodoEncontrado: object}>}
 */
export async function buscarRgfMaisRecente(idEnte, noAnexo, anoReferencia = new Date().getFullYear()) {
  const tentativas = [];

  for (const candidato of gerarCandidatosDePeriodo(anoReferencia)) {
    const resultado = await buscarAnexoRgf({ idEnte, noAnexo, ...candidato });
    tentativas.push({ ...candidato, linhasEncontradas: resultado.linhas.length });

    if (resultado.linhas.length > 0) {
      return {
        linhas: resultado.linhas,
        url: resultado.url,
        periodoEncontrado: candidato,
      };
    }
  }

  throw new Error(
    `Nenhum dado publicado foi encontrado para ${noAnexo} do ente ${idEnte} ` +
      `nos periodos tentados: ${JSON.stringify(tentativas)}`
  );
}

export { buscarAnexoRgf };
