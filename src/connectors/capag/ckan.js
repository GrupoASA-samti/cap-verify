/**
 * Conector: Tesouro Transparente - CKAN (dataset CAPAG Municipios)
 * Portal: https://www.tesourotransparente.gov.br/ckan/dataset/9ff93162-409e-48b5-91d9-cf645a47fdfc
 * ("Capacidade de Pagamento de Municipios")
 *
 * Este modulo so fala com a API CKAN: descobre os recursos do dataset e
 * escolhe, entre os recursos de DADOS (nao a documentacao de
 * metadados), o mais recentemente atualizado segundo o proprio CKAN -
 * NUNCA pelo ano mencionado no nome do recurso, conforme pedido.
 *
 * Confirmado via metadados oficiais (Metadados.pdf deste dataset,
 * consultado em 2026):
 *   - Dataset: "Capacidade de Pagamento de Municipios", id
 *     9ff93162-409e-48b5-91d9-cf645a47fdfc.
 *   - "A divulgacao e quadrimestral" (para a apuracao preliminar atual).
 *   - O arquivo de dados e uma planilha com multiplas abas: "Previa da
 *     Capag" (classificacao atual, atualizada por quadrimestre), "Capag
 *     Ano Base <ano>" (apuracao final de um ano-base especifico, que
 *     fica alguns anos atras da previa) e "Ranking" (ranking de
 *     qualidade da informacao contabil e fiscal).
 *   - Colunas confirmadas da aba "Previa da Capag": A = Codigo
 *     Municipio Completo (codigo IBGE), B = Nome_Municipio, C = UF,
 *     D = CAPAG (classificacao final: A, B, C ou n.d.), E-J =
 *     indicadores 1/2/3 e notas, K = ICF, L = Observacao.
 *
 * NAO EXECUTADO: nenhuma chamada deste modulo foi feita de fato (sem
 * acesso a rede neste ambiente). A URL exata do endpoint Action API
 * abaixo segue a convencao padrao do CKAN (versao 3) - o mesmo padrao
 * usado por outros catalogos CKAN do governo federal - mas nao foi
 * confirmada contra uma resposta real deste portal especifico. Os
 * nomes, formatos e datas dos recursos de dados tambem nao foram
 * inspecionados ao vivo.
 */

import { DATASET_ID, buscarNaOrigemOficial } from './origem-oficial.js';
const CKAN_API_BASE = 'https://www.tesourotransparente.gov.br/ckan/api/3/action';

const FORMATOS_DE_DADOS_ACEITOS = ['XLSX', 'XLS'];

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function pareceSerDocumentacao(recurso) {
  const nome = normalizar(recurso.name ?? recurso.description ?? '');
  return nome.includes('METADADO') || normalizar(recurso.format) === 'PDF';
}

function temFormatoDeDadosAceito(recurso) {
  const formato = normalizar(recurso.format);
  if (FORMATOS_DE_DADOS_ACEITOS.includes(formato)) return true;
  const url = normalizar(recurso.url);
  return FORMATOS_DE_DADOS_ACEITOS.some((ext) => url.endsWith(`.${ext}`));
}

function dataDeReferencia(recurso) {
  // CKAN normalmente expoe last_modified (quando o ARQUIVO foi
  // atualizado) e created (quando o RECURSO foi cadastrado). Preferimos
  // last_modified por refletir melhor "a data de referencia do
  // arquivo"; caimos para created quando ausente.
  return recurso.last_modified || recurso.created || null;
}

/**
 * Busca os metadados do dataset CAPAG Municipios no CKAN e escolhe,
 * entre os recursos de dados (XLSX/XLS, excluindo documentacao), o mais
 * recentemente atualizado segundo o proprio CKAN - nunca pelo ano no
 * nome do recurso.
 *
 * @returns {Promise<{
 *   recurso: { id: string, name: string, format: string, url: string, last_modified: string|null, created: string|null },
 *   urlPackageShow: string,
 *   todosOsRecursos: Array<{ id: string, name: string, format: string, lastModified: string|null }>
 * }>}
 */
export async function buscarRecursoCapagMaisRecente() {
  const url = `${CKAN_API_BASE}/package_show?id=${DATASET_ID}`;
  const resposta = await buscarNaOrigemOficial(url); // so a origem oficial; redirecionamentos conferidos

  if (!resposta.ok) {
    throw new Error(
      `Falha ao consultar o dataset CAPAG Municipios na API CKAN do Tesouro Transparente ` +
        `(HTTP ${resposta.status}). URL: ${url}`
    );
  }

  const corpo = await resposta.json();

  if (!corpo?.success || !Array.isArray(corpo?.result?.resources)) {
    throw new Error(
      `Resposta inesperada da API CKAN para o dataset CAPAG Municipios (sem "result.resources"). ` +
        `URL: ${url}`
    );
  }

  const recursos = corpo.result.resources;

  const todosOsRecursos = recursos.map((r) => ({
    id: r.id,
    name: r.name,
    format: r.format,
    lastModified: dataDeReferencia(r),
  }));

  const candidatos = recursos.filter(
    (r) => !pareceSerDocumentacao(r) && temFormatoDeDadosAceito(r)
  );

  if (candidatos.length === 0) {
    throw new Error(
      `Nenhum recurso de dados (XLSX/XLS, excluindo documentacao de metadados) foi encontrado no ` +
        `dataset CAPAG Municipios. Recursos disponiveis: ${JSON.stringify(todosOsRecursos)}`
    );
  }

  const comData = candidatos.filter((r) => dataDeReferencia(r));
  const semData = candidatos.filter((r) => !dataDeReferencia(r));

  // Ordena pelo mais recentemente atualizado segundo o proprio CKAN -
  // nunca pelo ano no nome do recurso.
  comData.sort((a, b) => new Date(dataDeReferencia(b)) - new Date(dataDeReferencia(a)));

  // Se nenhum candidato tiver data de atualizacao exposta pela API, nao
  // inventamos uma ordem por nome/ano - ficamos com o primeiro da lista
  // retornada pela API e isso fica registrado em todosOsRecursos para
  // conferencia manual.
  const recursoEscolhido = comData[0] ?? semData[0];

  return { recurso: recursoEscolhido, urlPackageShow: url, todosOsRecursos };
}
