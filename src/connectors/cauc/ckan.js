/**
 * Conector: Tesouro Transparente - CKAN (dataset CAUC)
 * Portal: https://www.tesourotransparente.gov.br/ckan/dataset/72b5f371-0c35-4613-8076-c99c821a6410
 *
 * Este modulo so fala com a API CKAN: descobre os recursos do dataset "CAUC"
 * e escolhe o recurso de DADOS (CSV) dos MUNICIPIOS e o recurso de
 * metadados dos municipios.
 *
 * Confirmado por consulta real a API CKAN (06/11/2026):
 *   - Dataset "CAUC", id 72b5f371-0c35-4613-8076-c99c821a6410, name "cauc".
 *   - 4 recursos: "Metadados CAUC Estados e DF" (PDF), "Metadados CAUC
 *     Municipios" (PDF), "Relatorio da situacao dos estados e do DF no CAUC"
 *     (CSV) e "Relatorio da situacao dos municipios no CAUC" (CSV).
 *   - Os metadados oficiais dizem: periodicidade diaria, divulgacao em dias
 *     uteis; os CSV sao reescritos a cada divulgacao (o CKAN expoe a data em
 *     last_modified).
 *
 * Aqui nao se escolhe nada pelo ano nem pela data no nome do recurso: o
 * recurso de municipios e identificado por ser o UNICO recurso CSV cujo
 * nome cita "municipios" (e nao "estados"). Se houver zero ou mais de um,
 * o conector devolve erro explicando - nunca escolhe um.
 */

import { DATASET_ID, buscarNaOrigemOficial } from './origem-oficial.js';
const CKAN_API_BASE = 'https://www.tesourotransparente.gov.br/ckan/api/3/action';

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

function ehCsv(recurso) {
  if (normalizar(recurso.format) === 'CSV') return true;
  return normalizar(recurso.url).endsWith('.CSV');
}

function ehMetadado(recurso) {
  return normalizar(recurso.name).includes('METADADO');
}

function citaMunicipios(recurso) {
  return normalizar(recurso.name).includes('MUNICIPIO');
}

function citaEstados(recurso) {
  const nome = normalizar(recurso.name);
  return nome.includes('ESTADO') || /\bDF\b/.test(nome);
}

function resumir(r) {
  return {
    id: r.id,
    name: r.name,
    format: r.format,
    lastModified: r.last_modified || r.created || null,
  };
}

/**
 * @returns {Promise<{
 *   recursoDados: object,
 *   recursoMetadados: object|null,
 *   urlPackageShow: string,
 *   todosOsRecursos: Array<{ id: string, name: string, format: string, lastModified: string|null }>
 * }>}
 */
export async function buscarRecursosCaucMunicipios() {
  const url = `${CKAN_API_BASE}/package_show?id=${DATASET_ID}`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar o dataset CAUC na API CKAN do Tesouro Transparente (HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const corpo = await resposta.json();

  if (!corpo?.success || !Array.isArray(corpo?.result?.resources)) {
    throw new Error(
      `Resposta inesperada da API CKAN para o dataset CAUC (sem "result.resources"). URL: ${url}`
    );
  }

  const recursos = corpo.result.resources;
  const todosOsRecursos = recursos.map(resumir);

  const candidatosDeDados = recursos.filter(
    (r) => ehCsv(r) && !ehMetadado(r) && citaMunicipios(r) && !citaEstados(r)
  );

  if (candidatosDeDados.length !== 1) {
    throw new Error(
      `Esperava exatamente 1 recurso CSV de dados dos municipios no dataset CAUC, encontrei ` +
        `${candidatosDeDados.length}. Recursos disponiveis: ${JSON.stringify(todosOsRecursos)}`
    );
  }

  const candidatosDeMetadados = recursos.filter(
    (r) => ehMetadado(r) && citaMunicipios(r) && !citaEstados(r)
  );

  return {
    recursoDados: candidatosDeDados[0],
    recursoMetadados: candidatosDeMetadados.length === 1 ? candidatosDeMetadados[0] : null,
    urlPackageShow: url,
    todosOsRecursos,
  };
}
