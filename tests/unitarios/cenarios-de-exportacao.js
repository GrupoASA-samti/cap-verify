// Cenarios compartilhados pelos testes de exportacao (nao e um teste: nao termina em .test.js).
// Os resultados por municipio sao montados pelo PROPRIO consolidador (criarConsultor) com dependencias
// simuladas, entao tem exatamente o formato real. Nada aqui usa rede.
import { criarConsultor } from '../../src/app/consolidar.js';
import { ITENS_DO_EXTRATO, grupoDoItem } from '../../src/connectors/cauc/itens.js';
import { buscarTransferenciasCorrentes } from '../../src/connectors/ibge/transferencias-correntes.js';

const COLETA = '2026-11-07T12:09:37.142Z';

const siconfiItem = (valor, periodo = 2) => ({
  status: 'ok', valor, exercicio: 2026, periodicidade: 'Q', periodo,
  fonte: 'Siconfi - RGF, RGF-Anexo 01', dataColeta: '2026-11-07T12:10:00.000Z', urlOrigem: 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf?id_ente=1',
});

/** 28 itens reais do extrato: 1.1 futuro, 1.2 "!", 1.3 Desabilitado, 1.4 vencido, o resto com validade futura. */
export function itensDoCaucFalsos() {
  return Object.keys(ITENS_DO_EXTRATO).map((item, i) => {
    const base = { item, grupo: grupoDoItem(item), descricao: ITENS_DO_EXTRATO[item] };
    if (i === 1) return { ...base, valorOriginal: '!', situacao: 'sem-comprovacao', dataDeValidade: null, validadeJaPassada: null };
    if (i === 2) return { ...base, valorOriginal: 'Desabilitado', situacao: 'desabilitado', dataDeValidade: null, validadeJaPassada: null };
    if (i === 3) return { ...base, valorOriginal: '01/10/26', situacao: 'data-de-validade', dataDeValidade: '2026-10-01', validadeJaPassada: true };
    return { ...base, valorOriginal: '30/01/27', situacao: 'data-de-validade', dataDeValidade: '2027-01-30', validadeJaPassada: false };
  });
}

function caucFalso() {
  const itens = itensDoCaucFalsos();
  const contar = (s) => itens.filter((i) => i.situacao === s).length;
  return {
    status: 'ok', itens, dataDaPesquisa: '2026-11-07', dataDaPesquisaTexto: '07/11/2026', dataArquivo: '2026-11-07T11:10:05.987484',
    fonte: 'Tesouro Transparente - CKAN, dataset "CAUC"', dataColeta: COLETA,
    urlRecurso: 'https://www.tesourotransparente.gov.br/ckan/dataset/x/resource/y/download/mun.csv',
    nomeDoRecurso: 'Relatório da situação dos municípios no CAUC', populacaoCauc: '55755', codigoSiafi: '1567', abrangencia: 'CNPJ principal',
    resumo: {
      totalDeItens: itens.length, comDataDeValidade: contar('data-de-validade'), semComprovacao: contar('sem-comprovacao'),
      desabilitados: contar('desabilitado'), vazios: 0, valoresNaoReconhecidos: 0,
    },
  };
}

/**
 * Indicador A no formato REAL do conector (a funcao verdadeira roda com um fetch falso, sem rede).
 * `transferencias`: true = valores de Taua em 2025 (412.518.643,81 / 478.576.619,30 = 86,2%); false = a API
 * nao tem os componentes de 2025 para o municipio.
 */
export async function transferenciasFalsas(codigo, transferencias = true) {
  const fetchFalso = async () => ({
    ok: true,
    status: 200,
    json: async () =>
      transferencias
        ? [
            { id: 28144, res: [{ localidade: String(codigo).slice(0, 6), res: { 2025: '478576619.3' }, notas: { 2025: null } }] },
            { id: 165612, res: [{ localidade: String(codigo).slice(0, 6), res: { 2025: '412518643.81' }, notas: { 2025: null } }] },
          ]
        : [],
  });
  return buscarTransferenciasCorrentes(codigo, { fetch: fetchFalso, agora: () => new Date(COLETA) });
}

function dependenciasDe({ nome = 'Tauá', uf = 'CE', ibge = true, siconfi = true, capag = true, cauc = true, transferencias = true, textoDoMotivo } = {}) {
  return {
    consultarMunicipio: async (codigo) => {
      if (!ibge) throw new Error(textoDoMotivo ?? 'IBGE fora do ar');
      return {
        municipio: { codigoIbge: codigo, nome, uf: { sigla: uf, nome: uf }, fonte: 'IBGE', dataColeta: COLETA },
        populacao: { valor: 65035, ano: 2026, dataReferencia: '01/07/2026', fonte: 'IBGE - SIDRA, tabela 6579', dataColeta: COLETA, urlOrigem: 'http://exemplo.test/sem-https' },
        indicadores: { percentualTransferenciasCorrentes: await transferenciasFalsas(codigo, transferencias) },
      };
    },
    consultarIndicadoresFiscais: async () => {
      if (!siconfi) throw new Error(textoDoMotivo ?? 'Siconfi fora do ar');
      return {
        percentualDespesaComPessoal: siconfiItem(38.02),
        percentualDclSobreRcl: { ...siconfiItem(-11.495842558413246), dcl: -55932863, rcl: 486548617.17, colunaDcl: 'Até o 2º Quadrimestre' },
        percentualDclSobreRclAjustada: siconfiItem(-12.3),
      };
    },
    obterContextoCapag: async () => ({ contexto: {}, cache: { origem: 'cache', coletadoEm: COLETA, idadeMs: 60000 } }),
    buscarClassificacaoCapag: async (codigo) =>
      capag
        ? {
            status: 'ok', classificacaoCapag: 'B', referenciaArquivo: '01/09/2026', exercicioOuAnoBase: 2025, nomeDoRecurso: 'Capag Municípios 2026 - 01/09/2026',
            dataArquivo: '2026-09-15T21:37:20', fonte: 'Tesouro Transparente - CKAN, dataset "Capacidade de Pagamento de Municipios"',
            dataColeta: COLETA, urlRecurso: 'https://www.tesourotransparente.gov.br/ckan/dataset/z/resource/w/download/capag.xlsx',
          }
        : {
            status: 'indisponivel', classificacaoCapag: null, fonte: 'Tesouro Transparente - CKAN', dataColeta: COLETA, urlRecurso: null,
            motivo: textoDoMotivo ?? `Bloco documentado confirmado, mas o codigo ${codigo} NAO foi encontrado na coluna "Código Município Completo".`,
          },
    obterContextoCauc: async () => ({ contexto: {}, cache: { origem: 'cache', coletadoEm: COLETA, idadeMs: 60000 } }),
    buscarSituacaoCauc: async (codigo) =>
      cauc
        ? caucFalso()
        : { status: 'indisponivel', codigoIbge: codigo, motivo: textoDoMotivo ?? 'Erro de rede ao baixar o CSV do CAUC: fetch failed', fonte: 'CAUC', dataColeta: COLETA, urlRecurso: null },
  };
}

/** Resultado completo de um municipio, no formato real do consolidador. */
export async function resultadoFalso(codigo, opcoes = {}) {
  return criarConsultor(dependenciasDe(opcoes))(codigo);
}

const itemDoLote = (codigoIbge, nome, uf, estado, extras = {}) => ({
  codigoIbge, nome, uf, estado, iniciadoEm: '2026-11-07T12:09:40.000Z', concluidoEm: '2026-11-07T12:09:50.000Z', duracaoMs: 10_340, fontes: {}, erro: null, ...extras,
});

/**
 * Lote de 5 municipios, um por situacao:
 *  2313302 Taua: tudo ok | 5101837 Boa Esperanca do Norte: CAPAG indisponivel | 2312908 Sobral: Siconfi caiu inteiro
 *  3550308 Sao Paulo: erro no municipio | 2304400 Fortaleza: cancelado antes de ser consultado
 */
export async function cenarioBase() {
  const resultados = {
    2313302: await resultadoFalso('2313302'),
    5101837: await resultadoFalso('5101837', { nome: 'Boa Esperança do Norte', uf: 'MT', capag: false, transferencias: false }),
    2312908: await resultadoFalso('2312908', { nome: 'Sobral', uf: 'CE', siconfi: false, textoDoMotivo: undefined }),
  };
  const lote = {
    id: 'abc123def456', estado: 'cancelado', criadoEm: '2026-11-07T12:09:30.000Z', concluidoEm: '2026-11-07T12:10:05.000Z',
    total: 5, concluidos: 5, emAndamento: 0, comAlgumaFonteIndisponivel: 2,
    arquivosNacionais: { capag: { coletadoEm: COLETA }, cauc: { coletadoEm: COLETA } },
    itens: [
      itemDoLote('2313302', 'Tauá', 'CE', 'concluido'),
      itemDoLote('5101837', 'Boa Esperança do Norte', 'MT', 'concluido'),
      itemDoLote('2312908', 'Sobral', 'CE', 'concluido'),
      itemDoLote('3550308', 'São Paulo', 'SP', 'erro', { erro: 'queda de rede simulada no municipio' }),
      itemDoLote('2304400', 'Fortaleza', 'CE', 'cancelado', { iniciadoEm: null, concluidoEm: null, duracaoMs: null }),
    ],
  };
  return { lote, resultados };
}

/** Lote de 1 municipio cujos textos tentam virar formula no Excel. */
export async function cenarioMalicioso() {
  const nome = '=HYPERLINK("http://evil.example","clique")';
  const motivo = '@SUM(1,2) e depois +cmd|calc e -2+3';
  const resultado = await resultadoFalso('2313302', { nome, uf: '+1', capag: false, textoDoMotivo: motivo });
  const lote = {
    id: 'abc123def456', estado: 'concluido', criadoEm: '2026-11-07T12:09:30.000Z', concluidoEm: '2026-11-07T12:10:05.000Z',
    total: 2, concluidos: 2, emAndamento: 0, comAlgumaFonteIndisponivel: 1, arquivosNacionais: {},
    itens: [
      itemDoLote('2313302', nome, '+1', 'concluido'),
      itemDoLote('2312908', ' =1+1', '\t=cmd', 'erro', { erro: '-2+3 \r=SOMA(A1)' }),
    ],
  };
  return { lote, resultados: { 2313302: resultado }, nome, motivo };
}

// ---------------------------------------------------------------- leitura das abas montadas
export const aba = (abas, nome) => abas.find((a) => a.sheet === nome);
export const linhasDeDados = (a) => a.data.slice(1);
export const valores = (linha) => linha.map((c) => (c === null || c === undefined ? null : c.value));
export const cabecalho = (a) => a.data[0].map((c) => c.value);
export const indiceDaColuna = (a, titulo) => {
  const i = cabecalho(a).indexOf(titulo);
  if (i === -1) throw new Error(`coluna nao encontrada: ${titulo}. Colunas: ${cabecalho(a).join(' | ')}`);
  return i;
};
export const celulaDe = (a, linha, titulo) => linha[indiceDaColuna(a, titulo)];
export function todasAsCelulas(abas) {
  return abas.flatMap((a) => a.data.flatMap((linha) => linha.filter((c) => c !== null && c !== undefined)));
}
