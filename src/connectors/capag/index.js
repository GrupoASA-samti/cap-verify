import { buscarRecursoCapagMaisRecente } from './ckan.js';
import { extrairClassificacaoCapag, lerPlanilhaCapag } from './planilha.js';

const TAMANHO_MAXIMO_DA_DESCRICAO_NO_RESULTADO = 800;

/**
 * Busca a classificacao CAPAG de um municipio a partir do conjunto de
 * dados abertos oficial do Tesouro Transparente (CKAN), na aba "Previa
 * da CAPAG" do recurso de dados mais recentemente atualizado do
 * dataset "Capacidade de Pagamento de Municipios".
 *
 * Mantido ISOLADO de CAUC, irregularidades do Transferegov e dos
 * percentuais vindos do Siconfi - nao reutiliza nem mistura nada desses
 * conectores (nenhum deles e importado aqui).
 *
 * TRES COISAS DIFERENTES, MANTIDAS SEPARADAS:
 *   - classificacaoCapag: o valor da coluna CAPAG do bloco dos metadados,
 *     na linha do municipio (ver planilha.js).
 *   - referenciaArquivo: a data de referencia do arquivo (dd/mm/aaaa),
 *     lida do nome do recurso no CKAN (ou, se la nao houver uma data
 *     unica, da descricao). nomeDoRecurso guarda o nome completo e
 *     dataArquivo guarda a data de atualizacao que o proprio CKAN expoe.
 *   - exercicioOuAnoBase: o ano-base, lido SOMENTE da descricao do
 *     recurso no CKAN (campo "description"). Nunca do nome do arquivo e
 *     nunca de rotulos de coluna. Se a descricao nao trouxer um unico
 *     ano-base, fica null com a explicacao.
 *
 * CONTEXTO COMPARTILHADO (etapa 3 da aplicacao web): o arquivo nacional e
 * grande e igual para todos os municipios. `carregarContextoCapag()` faz a
 * parte pesada (descobrir o recurso no CKAN, baixar e ler a planilha) UMA
 * vez; passando o resultado em `opcoes.contexto`, varias consultas
 * reaproveitam o mesmo arquivo. Nesse caso `dataColeta` e a data em que o
 * ARQUIVO foi coletado (nao a da consulta). Sem contexto, o comportamento e o
 * de sempre: cada chamada descobre e baixa o arquivo.
 *
 * @param {string|number} codigoIbge
 * @param {{ nomeEsperado?: string|null, ufEsperada?: string|null, contexto?: object }} [opcoes]
 *   Conferencias opcionais da linha do municipio na planilha e, opcionalmente,
 *   o contexto ja carregado.
 */
export async function buscarClassificacaoCapag(codigoIbge, opcoes = {}) {
  const contexto = opcoes?.contexto ?? null;
  const dataColeta = contexto ? contexto.coletadoEm : new Date().toISOString();

  let descoberta;
  try {
    descoberta = contexto ? { recurso: contexto.recurso } : await buscarRecursoCapagMaisRecente();
  } catch (erro) {
    return {
      status: 'indisponivel',
      classificacaoCapag: null,
      motivo: `Nao foi possivel descobrir o recurso de dados CAPAG no CKAN: ${erro.message}`,
      referenciaArquivo: null,
      referenciaArquivoIso: null,
      referenciaArquivoOrigem: 'Busca interrompida antes de identificar o recurso.',
      nomeDoRecurso: null,
      dataArquivo: null,
      formatoRecurso: null,
      exercicioOuAnoBase: null,
      exercicioOuAnoBaseObservacao:
        'Busca interrompida antes de ler a descricao do recurso - nao ha ainda recurso identificado.',
      descricaoDoRecurso: null,
      fonte: 'Tesouro Transparente - CKAN, dataset "Capacidade de Pagamento de Municipios"',
      dataColeta,
      urlRecurso: null,
    };
  }

  const { recurso } = descoberta;

  const nomeDoRecurso = recurso?.name ?? null;
  const descricaoLimpa = limparTexto(recurso?.description);
  const anoBase = extrairAnoBaseDaDescricao(descricaoLimpa);
  const dataDeReferencia = extrairDataDeReferencia([
    ['nome do recurso no CKAN', nomeDoRecurso],
    ['descricao do recurso no CKAN', descricaoLimpa],
  ]);

  const base = {
    referenciaArquivo: dataDeReferencia ? dataDeReferencia.dataBr : nomeDoRecurso,
    referenciaArquivoIso: dataDeReferencia ? dataDeReferencia.iso : null,
    referenciaArquivoOrigem: dataDeReferencia
      ? `Data dd/mm/aaaa lida do ${dataDeReferencia.origem}; e a referencia do arquivo, nao o ano-base.`
      : 'Nao foi encontrada uma unica data dd/mm/aaaa no nome nem na descricao do recurso; ' +
        'referenciaArquivo repete o nome do recurso.',
    nomeDoRecurso,
    dataArquivo: recurso?.last_modified || recurso?.created || null,
    formatoRecurso: recurso?.format ?? null,
    exercicioOuAnoBase: anoBase.anoBase,
    exercicioOuAnoBaseObservacao:
      anoBase.anoBase !== null
        ? 'Lido da descricao do recurso no CKAN (campo "description"), nao do nome do arquivo nem de ' +
          'rotulos de coluna. Separado da referencia do arquivo (referenciaArquivo).'
        : `Nenhum ano-base foi identificado na descricao do recurso no CKAN (${anoBase.motivo}). ` +
          'Nao foi deduzido do nome do arquivo.',
    descricaoDoRecurso: descricaoLimpa
      ? descricaoLimpa.length > TAMANHO_MAXIMO_DA_DESCRICAO_NO_RESULTADO
        ? `${descricaoLimpa.slice(0, TAMANHO_MAXIMO_DA_DESCRICAO_NO_RESULTADO)}...`
        : descricaoLimpa
      : null,
    fonte:
      'Tesouro Transparente - CKAN, dataset "Capacidade de Pagamento de Municipios", aba "Previa da CAPAG"',
    dataColeta,
    urlRecurso: recurso?.url ?? null,
  };

  let extraido;
  try {
    extraido = await extrairClassificacaoCapag(recurso.url, codigoIbge, {
      nomeEsperado: opcoes?.nomeEsperado ?? null,
      ufEsperada: opcoes?.ufEsperada ?? null,
      planilha: contexto?.planilha,
    });
  } catch (erro) {
    return {
      ...base,
      status: 'indisponivel',
      classificacaoCapag: null,
      motivo: `Nao foi possivel ler a planilha CAPAG: ${erro.message}`,
    };
  }

  if (extraido.status !== 'ok') {
    return {
      ...base,
      status: 'indisponivel',
      classificacaoCapag: null,
      motivo: extraido.motivo,
      diagnostico: extraido.diagnostico,
    };
  }

  return {
    ...base,
    status: 'ok',
    classificacaoCapag: extraido.classificacaoCapag,
    diagnostico: extraido.diagnostico,
  };
}

/**
 * Faz a parte pesada UMA vez: descobre o recurso CAPAG mais recente no CKAN,
 * baixa a planilha e a le. O resultado serve de `opcoes.contexto` em
 * buscarClassificacaoCapag e NAO deve ser alterado (e compartilhado).
 * Lanca erro se a descoberta ou o download falharem.
 *
 * @returns {Promise<{ coletadoEm: string, recurso: object, planilha: object }>}
 */
export async function carregarContextoCapag() {
  const coletadoEm = new Date().toISOString();
  const { recurso } = await buscarRecursoCapagMaisRecente();
  const planilha = await lerPlanilhaCapag(recurso.url);
  return { coletadoEm, recurso, planilha };
}

/** Remove tags HTML e espacos repetidos de um texto de metadado do CKAN. */
function limparTexto(texto) {
  return String(texto ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function semAcentoEmMaiusculas(texto) {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Procura o ano-base na DESCRICAO do recurso no CKAN. Padrao principal:
 * "ano-base"/"ano base" seguido, sem digitos no meio, de um ano 20xx
 * (ex.: "o ano-base e 2025 para todos os municipios"). So se esse padrao
 * nao achar nada, tenta o ano imediatamente antes de "ano-base". Devolve
 * o ano apenas se houver exatamente UM ano distinto; com mais de um, ou
 * nenhum, devolve null com o motivo - nunca escolhe um.
 *
 * ATENCAO: o texto real da descricao nao foi visto por mim; estes
 * padroes sao deliberadamente simples. O resultado mostra a descricao
 * (descricaoDoRecurso) para conferencia.
 */
export function extrairAnoBaseDaDescricao(descricaoLimpa) {
  const texto = semAcentoEmMaiusculas(String(descricaoLimpa ?? ''));
  if (!texto) return { anoBase: null, motivo: 'a descricao do recurso esta vazia ou ausente' };

  const anosDepois = [...texto.matchAll(/ANO[\s-]*BASE[^0-9]{0,80}?(20\d{2})/g)].map((m) => Number(m[1]));
  const distintosDepois = [...new Set(anosDepois)];

  if (distintosDepois.length === 1) return { anoBase: distintosDepois[0], motivo: null };
  if (distintosDepois.length > 1) {
    return {
      anoBase: null,
      motivo: `a descricao cita mais de um ano apos "ano-base": ${distintosDepois.join(', ')}`,
    };
  }

  const anosAntes = [...texto.matchAll(/(20\d{2})[^0-9]{0,40}?ANO[\s-]*BASE/g)].map((m) => Number(m[1]));
  const distintosAntes = [...new Set(anosAntes)];

  if (distintosAntes.length === 1) return { anoBase: distintosAntes[0], motivo: null };
  if (distintosAntes.length > 1) {
    return {
      anoBase: null,
      motivo: `a descricao cita mais de um ano antes de "ano-base": ${distintosAntes.join(', ')}`,
    };
  }

  return { anoBase: null, motivo: 'a descricao nao traz um ano (20xx) ligado a "ano-base"' };
}

/**
 * Procura uma data dd/mm/aaaa UNICA em cada fonte, na ordem dada, e
 * devolve a primeira fonte que tiver exatamente uma data valida distinta.
 * Fontes sem data, ou com mais de uma data distinta, sao ignoradas.
 *
 * @param {Array<[string, string|null]>} fontes pares [origem, texto]
 */
export function extrairDataDeReferencia(fontes) {
  for (const [origem, texto] of fontes) {
    const encontradas = new Map();
    for (const m of String(texto ?? '').matchAll(/(?<!\d)(\d{2})\/(\d{2})\/(\d{4})(?!\d)/g)) {
      const dia = Number(m[1]);
      const mes = Number(m[2]);
      const ano = Number(m[3]);
      const data = new Date(Date.UTC(ano, mes - 1, dia));
      const valida =
        data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
      if (valida) {
        encontradas.set(`${m[1]}/${m[2]}/${m[3]}`, `${m[3]}-${m[2]}-${m[1]}`);
      }
    }
    if (encontradas.size === 1) {
      const [[dataBr, iso]] = [...encontradas.entries()];
      return { dataBr, iso, origem };
    }
  }
  return null;
}

export { buscarRecursoCapagMaisRecente, extrairClassificacaoCapag, lerPlanilhaCapag };
