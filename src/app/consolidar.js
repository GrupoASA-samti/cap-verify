/**
 * Camada de aplicacao (web): consolida os quatro conectores em "blocos"
 * independentes para a interface.
 *
 * REGRAS (ver CLAUDE.md):
 *   - Esta camada so ORQUESTRA: chama os conectores sem altera-los e
 *     traduz o resultado de cada um para um formato comum de bloco/campo.
 *   - Os blocos IBGE, Siconfi, CAPAG e CAUC NUNCA se misturam: cada um sai
 *     como bloco proprio, com seu proprio status, fonte e referencia, e
 *     uma falha em um nao afeta os outros.
 *   - Nada e inventado nem estimado: campo sem valor seguro fica com
 *     valor null e status "indisponivel" (com motivo) ou "pendente".
 *
 * Formato de um CAMPO:
 *   { chave, rotulo, valor, unidade, status: 'ok'|'indisponivel'|'pendente',
 *     motivo, fonte, referencia, dataColeta, urlOrigem }
 * Formato de um BLOCO:
 *   { id, titulo, status: 'ok'|'parcial'|'indisponivel'|'pendente',
 *     campos[], detalhes[], tabela?, aviso?, motivo?, bruto? }
 */

import { consultarMunicipio } from '../connectors/ibge/index.js';
import { consultarIndicadoresFiscais } from '../connectors/siconfi/index.js';
import { buscarClassificacaoCapag } from '../connectors/capag/index.js';
import { buscarSituacaoCauc } from '../connectors/cauc/index.js';
import { obterContextoCapag, obterContextoCauc } from './cache-fontes.js';

const TEMPO_LIMITE_POR_FONTE_MS = 120_000;
const ROTULO_OFICIAL_TRANSFERENCIAS = 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)';

const ORIGEM_DO_CACHE = {
  rede: 'baixado agora',
  cache: 'reaproveitado do cache',
  'cache-revalidado': 'reaproveitado do cache (metadados revalidados no CKAN)',
  'cache-sem-revalidar': 'reaproveitado do cache (sem conseguir revalidar)',
  'falha-recente': 'falha recente guardada',
};

/** Linhas de "Detalhes" sobre o arquivo nacional usado (cache da etapa 3). */
function detalhesDoCache(cache) {
  if (!cache) return [];
  const idade = Number.isFinite(cache.idadeMs) ? ` (idade: ${Math.round(cache.idadeMs / 60000)} min)` : '';
  return [
    { rotulo: 'Arquivo nacional', valor: `${ORIGEM_DO_CACHE[cache.origem] ?? cache.origem}${cache.origem === 'rede' ? '' : idade}` },
    { rotulo: 'Arquivo coletado em', valor: cache.coletadoEm ?? null },
    ...(cache.aviso ? [{ rotulo: 'Aviso do cache', valor: cache.aviso }] : []),
  ];
}

function campo({ chave, rotulo, valor = null, unidade = '', status, motivo = null, origem = {}, referencia = null }) {
  return {
    chave,
    rotulo,
    valor: status === 'ok' ? valor : null,
    unidade,
    status,
    motivo: status === 'ok' ? null : motivo,
    fonte: origem.fonte ?? null,
    referencia,
    dataColeta: origem.dataColeta ?? null,
    urlOrigem: origem.urlOrigem ?? origem.urlRecurso ?? null,
  };
}

function statusDoBloco(campos) {
  const avaliaveis = campos.filter((c) => c.status !== 'pendente');
  if (avaliaveis.length === 0) return 'pendente';
  const ok = avaliaveis.filter((c) => c.status === 'ok').length;
  if (ok === avaliaveis.length) return 'ok';
  return ok === 0 ? 'indisponivel' : 'parcial';
}

function dataBr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

function nomeDoPeriodo(item) {
  if (!item?.exercicio) return null;
  const tipo = item.periodicidade === 'Q' ? 'quadrimestre' : item.periodicidade === 'S' ? 'semestre' : 'periodo';
  return `${item.exercicio}, ${item.periodo}º ${tipo}`;
}

/** Executa um conector com limite de tempo; qualquer erro vira bloco indisponivel. */
async function executar(id, titulo, funcao, adaptar) {
  let temporizador;
  try {
    const limite = new Promise((_, rejeitar) => {
      temporizador = setTimeout(
        () => rejeitar(new Error(`tempo limite de ${TEMPO_LIMITE_POR_FONTE_MS / 1000}s excedido`)),
        TEMPO_LIMITE_POR_FONTE_MS
      );
    });
    const resultado = await Promise.race([funcao(), limite]);
    return adaptar(resultado);
  } catch (erro) {
    return {
      id,
      titulo,
      status: 'indisponivel',
      motivo: `Falha ao consultar esta fonte: ${erro?.message ?? erro}`,
      campos: [],
      detalhes: [],
    };
  } finally {
    clearTimeout(temporizador);
  }
}

// ---------------------------------------------------------------- IBGE
/**
 * Indicador A (IBGE): o percentual CALCULADO e os dois componentes oficiais, em campos separados para
 * que cada um carregue a sua referencia, fonte, URL e data de coleta. Valor ausente/invalido = indisponivel
 * com o motivo (nunca zero, nunca o valor de outro ano). O indicador B nao aparece aqui: segue pendente.
 */
function camposDeTransferenciasCorrentes(t) {
  if (!t || (t.status !== 'ok' && t.status !== 'indisponivel')) {
    return [
      campo({
        chave: 'ibge.transferenciasCorrentes',
        rotulo: ROTULO_OFICIAL_TRANSFERENCIAS,
        status: 'pendente',
        motivo: 'O conector do IBGE não devolveu o indicador.',
      }),
    ];
  }
  const ano = t.anoReferencia;
  const detalheDoMotivo = t.motivo ?? 'Indicador não disponível.';
  const componente = (chave, rotulo, comp) =>
    campo({
      chave,
      rotulo,
      valor: typeof comp?.valor === 'number' ? comp.valor : null,
      unidade: 'R$',
      status: typeof comp?.valor === 'number' ? 'ok' : 'indisponivel',
      motivo: `Componente sem valor de ${ano ?? 'referência'}: ${detalheDoMotivo}`,
      origem: t,
      referencia: `${ano}; IBGE, Finanças públicas (pesquisa ${t.pesquisa}), indicador ${comp?.indicador}: ${comp?.rotulo}`,
    });
  return [
    campo({
      chave: 'ibge.transferenciasCorrentes',
      rotulo: t.rotulo ?? ROTULO_OFICIAL_TRANSFERENCIAS,
      valor: t.valor ?? null,
      unidade: '%',
      status: t.status === 'ok' ? 'ok' : 'indisponivel',
      motivo: detalheDoMotivo,
      origem: t,
      referencia: ano ? `${ano}; calculado a partir dos componentes oficiais do IBGE (a API não fornece o percentual pronto para ${ano})` : null,
    }),
    componente('ibge.transferenciasCorrentes.numerador', 'Transferências correntes — numerador (R$)', t.componentes?.numerador),
    componente('ibge.transferenciasCorrentes.denominador', 'Total das receitas correntes — denominador (R$)', t.componentes?.denominador),
  ];
}

function adaptarIbge(r) {
  const campos = [
    campo({
      chave: 'ibge.populacao',
      rotulo: 'População estimada',
      valor: r.populacao?.valor ?? null,
      unidade: 'habitantes',
      status: r.populacao?.valor != null ? 'ok' : 'indisponivel',
      motivo: 'A fonte não devolveu a população estimada.',
      origem: r.populacao,
      referencia: r.populacao ? `${r.populacao.ano} (data de referência ${r.populacao.dataReferencia})` : null,
    }),
    ...camposDeTransferenciasCorrentes(r.indicadores?.percentualTransferenciasCorrentes),
  ];
  const t = r.indicadores?.percentualTransferenciasCorrentes;
  return {
    id: 'ibge',
    titulo: 'IBGE',
    status: statusDoBloco(campos),
    campos,
    detalhes: [
      { rotulo: 'Município', valor: r.municipio?.nome ?? null },
      { rotulo: 'UF', valor: r.municipio?.uf ? `${r.municipio.uf.sigla} (${r.municipio.uf.nome})` : null },
      { rotulo: 'Fonte do cadastro', valor: r.municipio?.fonte ?? null },
      { rotulo: 'Coleta do cadastro', valor: r.municipio?.dataColeta ?? null },
      ...(t?.status === 'ok' || t?.status === 'indisponivel'
        ? [
            { rotulo: 'Transferências correntes — fórmula', valor: t.formula ?? null },
            { rotulo: 'Transferências correntes — método', valor: t.metodo ?? null },
            { rotulo: 'Transferências correntes — código do município na API do IBGE (6 dígitos)', valor: t.codigoNaApi ?? null },
            { rotulo: 'Transferências correntes — rótulo do mesmo indicador na API do Panorama (só até 2024)', valor: t.rotuloNaApiDoPanorama ?? null },
          ]
        : []),
    ],
    municipio: r.municipio ? { codigoIbge: r.municipio.codigoIbge, nome: r.municipio.nome, uf: r.municipio.uf?.sigla } : null,
    bruto: r,
  };
}

// ------------------------------------------------------------- Siconfi
function adaptarSiconfi(r) {
  const montar = (chave, rotulo, item) =>
    campo({
      chave,
      rotulo,
      valor: item?.valor ?? null,
      unidade: '%',
      status: item?.status === 'ok' ? 'ok' : 'indisponivel',
      motivo: item?.motivo ?? 'Indicador não disponível.',
      origem: item ?? {},
      referencia: nomeDoPeriodo(item),
    });
  const campos = [
    montar('siconfi.despesaPessoal', 'Despesa com pessoal (% sobre a RCL ajustada)', r.percentualDespesaComPessoal),
    montar('siconfi.dclRcl', 'DCL/RCL — calculado (DCL ÷ RCL × 100)', r.percentualDclSobreRcl),
    montar('siconfi.dclRclAjustada', 'DCL/RCL ajustada — extraído da linha oficial', r.percentualDclSobreRclAjustada),
  ];
  return {
    id: 'siconfi',
    titulo: 'Siconfi (RGF)',
    status: statusDoBloco(campos),
    campos,
    aviso: 'Os dois índices de DCL/RCL são distintos e nunca se substituem: um é calculado aqui, o outro é a linha oficial ajustada.',
    detalhes:
      r.percentualDclSobreRcl?.status === 'ok'
        ? [
            { rotulo: 'DCL (item III)', valor: r.percentualDclSobreRcl.dcl },
            { rotulo: 'RCL (item IV)', valor: r.percentualDclSobreRcl.rcl },
            { rotulo: 'Coluna usada', valor: r.percentualDclSobreRcl.colunaDcl },
          ]
        : [],
    bruto: r,
  };
}

// --------------------------------------------------------------- CAPAG
function adaptarCapag(r, cache) {
  const ok = r.status === 'ok';
  const campos = [
    campo({
      chave: 'capag.classificacao',
      rotulo: 'Classificação CAPAG',
      valor: r.classificacaoCapag ?? null,
      status: ok ? 'ok' : 'indisponivel',
      motivo: r.motivo ?? 'Classificação não disponível.',
      origem: r,
      referencia: ok ? `arquivo de ${r.referenciaArquivo}; ano-base ${r.exercicioOuAnoBase ?? 'não identificado'}` : null,
    }),
  ];
  return {
    id: 'capag',
    titulo: 'CAPAG (Tesouro Nacional)',
    status: statusDoBloco(campos),
    campos,
    detalhes: [
      ...(ok
        ? [
            { rotulo: 'Recurso', valor: r.nomeDoRecurso },
            { rotulo: 'Referência do arquivo', valor: r.referenciaArquivo },
            { rotulo: 'Ano-base', valor: r.exercicioOuAnoBase },
            { rotulo: 'Atualização exposta pelo CKAN', valor: r.dataArquivo },
          ]
        : []),
      ...detalhesDoCache(cache),
    ],
    aviso: 'CAPAG é a capacidade de pagamento. Não indica irregularidade nem inadimplência.',
    bruto: r,
  };
}

// ---------------------------------------------------------------- CAUC
function adaptarCauc(r, cache) {
  const ok = r.status === 'ok';
  const resumo = r.resumo;
  const campos = [
    campo({
      chave: 'cauc.itens',
      rotulo: 'Itens do extrato do CAUC',
      valor: ok
        ? `${resumo.totalDeItens} itens: ${resumo.comDataDeValidade} com data de validade, ` +
          `${resumo.semComprovacao} sem comprovação (!), ${resumo.desabilitados} desabilitado(s)`
        : null,
      status: ok ? 'ok' : 'indisponivel',
      motivo: r.motivo ?? 'Situação do CAUC não disponível.',
      origem: r,
      referencia: ok ? `data da pesquisa ${dataBr(r.dataDaPesquisa)}; arquivo atualizado em ${dataBr(r.dataArquivo)}` : null,
    }),
  ];
  return {
    id: 'cauc',
    titulo: 'CAUC (Tesouro Nacional)',
    status: statusDoBloco(campos),
    campos,
    aviso:
      'Dados abertos do CAUC não substituem o extrato diário do sistema. O valor de cada item é a data de ' +
      'validade da informação; "!" significa que o CAUC não obteve a comprovação; "Desabilitado", que o item ' +
      'não está disponível na data da consulta. Esta tela não conclui "regular" ou "irregular".',
    tabela: ok
      ? {
          colunas: ['Item', 'Requisito', 'Valor no CAUC', 'Tipo de valor', 'Validade (ISO)'],
          linhas: r.itens.map((i) => [i.item, i.descricao, i.valorOriginal, i.situacao, i.dataDeValidade ?? '']),
        }
      : undefined,
    detalhes: [
      ...(ok
        ? [
            { rotulo: 'População informada pelo CAUC (só informativa)', valor: r.populacaoCauc },
            { rotulo: 'Código SIAFI', valor: r.codigoSiafi },
            { rotulo: 'Abrangência', valor: r.abrangencia },
          ]
        : []),
      ...detalhesDoCache(cache),
    ],
    bruto: r,
  };
}

// ----------------------------------------------------------- Pendências
function blocoPendencias() {
  const campos = [
    campo({
      chave: 'transferegov.irregularidades',
      rotulo: 'Irregularidades / inadimplências (Transferegov)',
      status: 'pendente',
      motivo:
        'Nenhuma API ou arquivo aberto do Transferegov publica isso por município (verificado em 06/11/2026). ' +
        'Conferência manual: consulta autenticada no Transferegov ou extrato diário do CAUC. O CAUC não preenche esta lacuna.',
    }),
    campo({
      chave: 'rotas.distanciaCapital',
      rotulo: 'Distância e duração até a capital',
      status: 'pendente',
      motivo:
        'Disponível somente na tela, no painel "Rotas até a capital" (Google Maps), sob demanda e com limite mensal. ' +
        'Os termos do Google não permitem guardar nem exportar o valor: ele não entra no lote nem no Excel.',
    }),
  ];
  return { id: 'pendencias', titulo: 'Pendências (sem fonte automatizada)', status: 'pendente', campos, detalhes: [] };
}

const DEPENDENCIAS_PADRAO = {
  consultarMunicipio,
  consultarIndicadoresFiscais,
  buscarClassificacaoCapag,
  buscarSituacaoCauc,
  obterContextoCapag,
  obterContextoCauc,
};

/**
 * Cria a funcao que consulta as quatro fontes em paralelo para um municipio.
 * As dependencias podem ser trocadas (testes sem rede). Na versao real, CAPAG
 * e CAUC usam o arquivo nacional em cache (cache-fontes.js): o arquivo e
 * baixado uma vez e reaproveitado por todos os municipios.
 */
export function criarConsultor(dependencias = {}) {
  const d = { ...DEPENDENCIAS_PADRAO, ...dependencias };

  return async function consultarTudo(codigoIbge) {
    const inicio = Date.now();

    const [ibge, siconfi, capag, cauc] = await Promise.all([
      executar('ibge', 'IBGE', () => d.consultarMunicipio(codigoIbge), adaptarIbge),
      executar('siconfi', 'Siconfi (RGF)', () => d.consultarIndicadoresFiscais(codigoIbge), adaptarSiconfi),
      executar(
        'capag',
        'CAPAG (Tesouro Nacional)',
        async () => {
          const { contexto, cache } = await d.obterContextoCapag();
          return { r: await d.buscarClassificacaoCapag(codigoIbge, { contexto }), cache };
        },
        ({ r, cache }) => adaptarCapag(r, cache)
      ),
      executar(
        'cauc',
        'CAUC (Tesouro Nacional)',
        async () => {
          const { contexto, cache } = await d.obterContextoCauc();
          return { r: await d.buscarSituacaoCauc(codigoIbge, { contexto }), cache };
        },
        ({ r, cache }) => adaptarCauc(r, cache)
      ),
    ]);

    const municipio = ibge.municipio ?? null;
    delete ibge.municipio;

    return {
      codigoIbge,
      municipio,
      geradoEm: new Date().toISOString(),
      duracaoMs: Date.now() - inicio,
      blocos: [ibge, siconfi, capag, cauc, blocoPendencias()],
    };
  };
}

/**
 * Consulta as quatro fontes em paralelo para um municipio.
 * @param {string} codigoIbge codigo IBGE de 7 digitos
 */
export const consultarTudo = criarConsultor();
