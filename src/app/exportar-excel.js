/**
 * Exportacao para Excel (etapa 4 da aplicacao web).
 *
 * Duas partes:
 *   - `montarPlanilhas(lote, resultados, opcoes)`: PURA (sem rede, sem disco, sem
 *     a biblioteca). Converte o resultado de um lote nas abas do arquivo, como
 *     dados de celulas. E aqui que ficam as regras de conteudo.
 *   - `gerarBuffer(abas)`: entrega as abas a biblioteca write-excel-file (versao
 *     fixa 4.1.1) e devolve os bytes do .xlsx.
 *
 * REGRAS (ver docs/app-web-etapa-04.md):
 *   - Cada fonte (IBGE, Siconfi, CAPAG, CAUC) tem as suas colunas e o seu status;
 *     nada de uma fonte preenche campo de outra. O CAUC so aparece como
 *     requisitos (aba "CAUC itens") e contagens; nao se conclui regular/irregular.
 *   - Valor ausente = celula VAZIA (nunca 0, nunca "N/A"). O motivo vai ao lado.
 *   - Transferegov: so existe o que uma pessoa registrou a mao (etapa 5), vindo de
 *     `opcoes.manuais` (conferencia vigente por municipio). Sem registro = "nao
 *     conferido" e celulas vazias (isso NAO significa "sem irregularidade"). O CAUC
 *     nunca preenche essas abas. Dados de rota saem como PENDENTES e vazios.
 *   - Conferencia manual com mais de 30 dias ganha so um aviso de texto; o aviso nao
 *     altera o estado nem presume regularidade ou irregularidade.
 *   - Todo texto e gravado com tipo texto explicito (nunca "Formula") e formato
 *     "@". Texto vindo de fora que comece com = + - @ TAB ou CR ganha um apostrofo
 *     na frente (defesa em profundidade contra injecao de formulas).
 *   - Nenhuma chamada de rede acontece aqui.
 */

import { ROTULOS_DOS_ESTADOS, LIMITES, dataLocalIso, diasEntre } from './manual-modelo.js';
import { capitalDaUf, ehCapitalEstadual } from '../connectors/localidades-ibge/capitais.js';

export const NOMES_DAS_ABAS = {
  resumo: 'Resumo',
  detalhes: 'Detalhes',
  caucItens: 'CAUC itens',
  transferegov: 'Transferegov (manual)',
  transferegovOcorrencias: 'Transferegov ocorrências',
  rotas: 'Rotas',
  notas: 'Fontes e notas',
};

const LIMITE_DE_TEXTO_DO_EXCEL = 32767;
const CARACTERES_DE_CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Prepara um texto para uma celula: remove caracteres de controle (que
 * corromperiam o XML), corta no limite do Excel e, se o texto puder ser lido
 * como formula (= + - @, ou comecar com TAB/CR), poe um apostrofo na frente.
 * Devolve string (possivelmente vazia) ou null se nao havia valor.
 */
export function neutralizarTexto(valor) {
  if (valor === null || valor === undefined) return null;
  let texto = String(valor).replace(CARACTERES_DE_CONTROLE, '');
  if (texto.length > LIMITE_DE_TEXTO_DO_EXCEL - 20) {
    texto = `${texto.slice(0, LIMITE_DE_TEXTO_DO_EXCEL - 20)} [texto truncado]`;
  }
  if (/^[\t\r]/.test(texto) || /^[ \t\r]*[=+\-@]/.test(texto)) texto = `'${texto}`;
  return texto;
}

// ---------------------------------------------------------------- celulas
const COR = {
  cabecalho: '#1f3a5f',
  ok: '#dff3e5',
  parcial: '#fdf1d6',
  indisponivel: '#fbe3e1',
  pendente: '#e8ecf2',
};

const TEXTO_DO_STATUS = {
  ok: 'ok',
  parcial: 'parcial',
  indisponivel: 'indisponível',
  pendente: 'pendente',
  cancelado: 'cancelado',
  erro: 'erro',
  concluido: 'concluído',
};

const FUNDO_DO_STATUS = {
  ok: COR.ok,
  concluido: COR.ok,
  parcial: COR.parcial,
  indisponivel: COR.indisponivel,
  erro: COR.indisponivel,
  pendente: COR.pendente,
  cancelado: COR.pendente,
};

/** Celula de texto (tipo texto explicito, formato "@"); sem valor -> celula vazia (null). */
function txt(valor, estilo = {}) {
  const texto = neutralizarTexto(valor);
  if (texto === null || texto === '') return null;
  return { value: texto, type: String, format: '@', alignVertical: 'top', ...estilo };
}

/** Celula numerica; sem numero finito -> celula vazia (nunca 0). */
function num(valor, formato) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  return { value: valor, type: Number, format: formato, align: 'right', alignVertical: 'top' };
}

/** Celula de data (so a data, em UTC) a partir de "AAAA-MM-DD..."; senao vazia. */
function dataUtc(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return null;
  const data = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(data.getTime())) return null;
  return { value: data, type: Date, format: 'dd/mm/yyyy', align: 'right', alignVertical: 'top' };
}

/** Celula de status, com texto legivel e cor de fundo (a cor so reforca o texto). */
function celulaDeStatus(status, textoPersonalizado) {
  const texto = textoPersonalizado ?? TEXTO_DO_STATUS[status] ?? String(status ?? '');
  return txt(texto, { backgroundColor: FUNDO_DO_STATUS[status] ?? COR.pendente, fontWeight: 'bold' });
}

const linhaDeCabecalho = (titulos) =>
  titulos.map((t) => ({
    value: t,
    type: String,
    format: '@',
    fontWeight: 'bold',
    textColor: '#ffffff',
    backgroundColor: COR.cabecalho,
    wrap: true,
    alignVertical: 'center',
  }));

/** Aceita so URLs https; qualquer outra coisa fica vazia. */
const urlSegura = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : null);

function aba(sheet, colunas, linhas, opcoes = {}) {
  return {
    sheet,
    columns: colunas.map((c) => ({ width: c.largura })),
    stickyRowsCount: 1,
    ...opcoes,
    data: [linhaDeCabecalho(colunas.map((c) => c.titulo)), ...linhas],
  };
}

// ------------------------------------------------------------ acesso ao dado
function contextoDoMunicipio(item, resultado, opcoes = {}) {
  const bloco = (id) => resultado?.blocos?.find((b) => b.id === id) ?? null;
  const campo = (id, chave) => bloco(id)?.campos?.find((c) => c.chave === chave) ?? null;
  return { item, resultado, bloco, campo, bruto: (id) => bloco(id)?.bruto ?? null, manual: conferenciaManual(opcoes, item.codigoIbge) };
}

/**
 * Conferencia manual VIGENTE do Transferegov para um municipio (ou "nao conferido" se nao ha).
 * `opcoes.manuais` = { [codigo]: { situacao, versao, registradoEm, dados } } (so as vigentes).
 */
function conferenciaManual(opcoes, codigo) {
  const m = opcoes.manuais?.[codigo] ?? null;
  if (!m?.dados) {
    return { situacao: 'nao_conferido', rotulo: ROTULOS_DOS_ESTADOS.nao_conferido, dados: null, antiga: false, dias: null, registradoEm: null, versao: null };
  }
  const d = m.dados;
  const dias = d.dataConferencia ? diasEntre(d.dataConferencia, dataLocalIso(opcoes.agora ?? new Date())) : null;
  return {
    situacao: d.situacao,
    rotulo: ROTULOS_DOS_ESTADOS[d.situacao] ?? ROTULOS_DOS_ESTADOS.nao_conferido,
    dados: d,
    antiga: dias !== null && dias > LIMITES.diasParaConferenciaAntiga,
    dias,
    registradoEm: m.registradoEm ?? null,
    versao: m.versao ?? null,
  };
}

// So a cor de fundo; o sentido esta no TEXTO da celula (a cor nao presume regularidade).
const FUNDO_DA_CONFERENCIA = {
  nao_conferido: 'pendente',
  conferido_sem_ocorrencia: 'ok',
  conferido_com_ocorrencia: 'indisponivel',
  nao_foi_possivel_confirmar: 'parcial',
};
const celulaDaConferencia = (m) => celulaDeStatus(FUNDO_DA_CONFERENCIA[m.situacao] ?? 'pendente', m.rotulo);
const avisoDeConferenciaAntiga = (m) =>
  m.antiga ? `Conferência feita há ${m.dias} dias (mais de ${LIMITES.diasParaConferenciaAntiga}). Aviso visual: não altera o estado nem indica regularidade ou irregularidade.` : null;

const concluido = (c) => c.item.estado === 'concluido' && Boolean(c.resultado);

/** Status de uma fonte para o Resumo: o do bloco (se consultado) ou o do municipio (erro/cancelado). */
function statusDaFonte(c, idDaFonte) {
  if (concluido(c)) return celulaDeStatus(c.bloco(idDaFonte)?.status ?? 'indisponivel');
  return celulaDeStatus(c.item.estado === 'erro' ? 'erro' : 'cancelado');
}

const valorDoCampo = (c, bloco, chave) => (concluido(c) ? c.campo(bloco, chave)?.valor ?? null : null);
const referenciaDoCampo = (c, bloco, chave) => (concluido(c) ? c.campo(bloco, chave)?.referencia ?? null : null);

function nomesDasFontesComProblema(c) {
  if (!concluido(c)) return null;
  const nomes = { ibge: 'IBGE', siconfi: 'Siconfi', capag: 'CAPAG', cauc: 'CAUC' };
  const lista = Object.entries(nomes)
    .map(([id, nome]) => {
      const status = c.bloco(id)?.status ?? 'indisponivel';
      return status === 'indisponivel' ? nome : status === 'parcial' ? `${nome} (parcial)` : null;
    })
    .filter(Boolean);
  return lista.length ? lista.join('; ') : null;
}

function observacaoDoLote(item) {
  if (item.estado === 'erro') return `Erro ao consultar: ${item.erro ?? 'sem detalhe'}`;
  if (item.estado === 'cancelado') return 'Lote cancelado antes de este município ser consultado.';
  if (item.estado !== 'concluido') return `Município não concluído (${item.estado}).`;
  return null;
}

// ----------------------------------------------------------------- Resumo
const COLUNAS_DO_RESUMO = [
  { titulo: 'Código IBGE', largura: 12, celula: (c) => txt(c.item.codigoIbge) },
  { titulo: 'Município', largura: 28, celula: (c) => txt(c.item.nome) },
  { titulo: 'UF', largura: 6, celula: (c) => txt(c.item.uf) },
  { titulo: 'Situação no lote', largura: 16, celula: (c) => celulaDeStatus(c.item.estado) },
  { titulo: 'Observação do lote', largura: 40, celula: (c) => txt(observacaoDoLote(c.item), { wrap: true }) },

  { titulo: 'IBGE — Status', largura: 14, celula: (c) => statusDaFonte(c, 'ibge') },
  { titulo: 'IBGE — População estimada (hab.)', largura: 16, celula: (c) => num(valorDoCampo(c, 'ibge', 'ibge.populacao'), '#,##0') },
  { titulo: 'IBGE — Referência da população', largura: 28, celula: (c) => txt(referenciaDoCampo(c, 'ibge', 'ibge.populacao')) },
  // Indicador A, CALCULADO a partir de dois componentes oficiais do IBGE (ver docs/pendencias-indicadores-ibge.md).
  // Sem dado de 2025 = celula vazia (nunca zero, nunca o valor de outro ano). O indicador B nao tem coluna: segue pendente.
  { titulo: 'IBGE — Transferências correntes (% das receitas correntes brutas realizadas) — calculado', largura: 24, celula: (c) => num(valorDoCampo(c, 'ibge', 'ibge.transferenciasCorrentes'), '0.00') },
  { titulo: 'IBGE — Transferências correntes — referência', largura: 34, celula: (c) => txt(referenciaDoCampo(c, 'ibge', 'ibge.transferenciasCorrentes'), { wrap: true }) },
  { titulo: 'IBGE — Transferências correntes — numerador (R$)', largura: 20, celula: (c) => num(valorDoCampo(c, 'ibge', 'ibge.transferenciasCorrentes.numerador'), '#,##0.00') },
  { titulo: 'IBGE — Transferências correntes — denominador: total das receitas correntes (R$)', largura: 22, celula: (c) => num(valorDoCampo(c, 'ibge', 'ibge.transferenciasCorrentes.denominador'), '#,##0.00') },

  { titulo: 'Siconfi — Status', largura: 14, celula: (c) => statusDaFonte(c, 'siconfi') },
  { titulo: 'Siconfi — Despesa com pessoal (% da RCL ajustada)', largura: 18, celula: (c) => num(valorDoCampo(c, 'siconfi', 'siconfi.despesaPessoal'), '0.00') },
  { titulo: 'Siconfi — DCL/RCL calculado (%)', largura: 16, celula: (c) => num(valorDoCampo(c, 'siconfi', 'siconfi.dclRcl'), '0.00') },
  { titulo: 'Siconfi — DCL/RCL ajustada, linha oficial (%)', largura: 18, celula: (c) => num(valorDoCampo(c, 'siconfi', 'siconfi.dclRclAjustada'), '0.00') },
  { titulo: 'Siconfi — Período (despesa com pessoal)', largura: 22, celula: (c) => txt(referenciaDoCampo(c, 'siconfi', 'siconfi.despesaPessoal')) },
  { titulo: 'Siconfi — Período (DCL/RCL)', largura: 22, celula: (c) => txt(referenciaDoCampo(c, 'siconfi', 'siconfi.dclRcl')) },

  { titulo: 'CAPAG — Status', largura: 14, celula: (c) => statusDaFonte(c, 'capag') },
  { titulo: 'CAPAG — Classificação', largura: 14, celula: (c) => txt(valorDoCampo(c, 'capag', 'capag.classificacao'), { align: 'center' }) },
  {
    titulo: 'CAPAG — Referência do arquivo',
    largura: 16,
    celula: (c) => (concluido(c) && c.bruto('capag')?.status === 'ok' ? txt(c.bruto('capag').referenciaArquivo) : null),
  },
  {
    titulo: 'CAPAG — Ano-base',
    largura: 10,
    celula: (c) => (concluido(c) && c.bruto('capag')?.status === 'ok' ? num(c.bruto('capag').exercicioOuAnoBase, '0') : null),
  },

  { titulo: 'CAUC — Status', largura: 14, celula: (c) => statusDaFonte(c, 'cauc') },
  {
    titulo: 'CAUC — Data da pesquisa',
    largura: 14,
    celula: (c) => (concluido(c) && c.bruto('cauc')?.status === 'ok' ? dataUtc(c.bruto('cauc').dataDaPesquisa) : null),
  },
  {
    titulo: 'CAUC — Itens com data de validade',
    largura: 14,
    celula: (c) => (concluido(c) && c.bruto('cauc')?.status === 'ok' ? num(c.bruto('cauc').resumo?.comDataDeValidade, '0') : null),
  },
  {
    titulo: 'CAUC — Itens sem comprovação ("!")',
    largura: 14,
    celula: (c) => (concluido(c) && c.bruto('cauc')?.status === 'ok' ? num(c.bruto('cauc').resumo?.semComprovacao, '0') : null),
  },
  {
    titulo: 'CAUC — Itens desabilitados',
    largura: 14,
    celula: (c) => (concluido(c) && c.bruto('cauc')?.status === 'ok' ? num(c.bruto('cauc').resumo?.desabilitados, '0') : null),
  },
  {
    titulo: 'CAUC — Itens com validade já passada na data da pesquisa',
    largura: 18,
    celula: (c) =>
      concluido(c) && c.bruto('cauc')?.status === 'ok'
        ? num((c.bruto('cauc').itens ?? []).filter((i) => i.validadeJaPassada === true).length, '0')
        : null,
  },

  // Conferencia MANUAL (etapa 5): sem registro = "nao conferido" (nunca "sem irregularidade").
  { titulo: 'Transferegov (manual) — Situação', largura: 26, celula: (c) => celulaDaConferencia(c.manual) },
  { titulo: 'Transferegov (manual) — Ocorrências informadas (qtd.)', largura: 18, celula: (c) => num(c.manual.dados?.quantidadeOcorrencias, '0') },
  { titulo: 'Transferegov (manual) — Data da conferência', largura: 16, celula: (c) => dataUtc(c.manual.dados?.dataConferencia) },
  { titulo: 'Transferegov (manual) — Responsável', largura: 22, celula: (c) => txt(c.manual.dados?.responsavel) },
  { titulo: 'Transferegov (manual) — Aviso', largura: 40, celula: (c) => txt(avisoDeConferenciaAntiga(c.manual), { wrap: true }) },
  // Rotas: so a situacao. Nenhuma distancia do Google e exportada (termos do Google); ela existe so na tela.
  { titulo: 'Rotas — Status', largura: 38, celula: (c) => celulaDeStatus('pendente', situacaoDasRotas(c.item).texto) },
  { titulo: 'Fontes indisponíveis ou parciais', largura: 26, celula: (c) => txt(nomesDasFontesComProblema(c), { wrap: true }) },
];

function abaResumo(lote, resultados, opcoes) {
  const linhas = lote.itens.map((item) => {
    const c = contextoDoMunicipio(item, resultados[item.codigoIbge], opcoes);
    return COLUNAS_DO_RESUMO.map((coluna) => coluna.celula(c));
  });
  return aba(NOMES_DAS_ABAS.resumo, COLUNAS_DO_RESUMO, linhas, { stickyColumnsCount: 2 });
}

// --------------------------------------------------------------- Detalhes
const COLUNAS_DOS_DETALHES = [
  { titulo: 'Código IBGE', largura: 12 },
  { titulo: 'Município', largura: 26 },
  { titulo: 'UF', largura: 6 },
  { titulo: 'Fonte', largura: 22 },
  { titulo: 'Campo', largura: 44 },
  { titulo: 'Valor', largura: 30 },
  { titulo: 'Unidade', largura: 12 },
  { titulo: 'Status', largura: 14 },
  { titulo: 'Motivo (se indisponível ou pendente)', largura: 60 },
  { titulo: 'Referência', largura: 36 },
  { titulo: 'Descrição da fonte', largura: 50 },
  { titulo: 'Coleta (UTC, ISO 8601)', largura: 26 },
  { titulo: 'URL de origem', largura: 60 },
];

function formatoDoValor(unidade) {
  if (unidade === '%') return '0.00';
  if (unidade === 'habitantes') return '#,##0';
  if (unidade === 'R$') return '#,##0.00';
  return '0.########';
}

function linhaDoDetalhe(item, fonte, campo, valor, unidade, status, motivo, referencia, descricao, coleta, url) {
  return [
    txt(item.codigoIbge),
    txt(item.nome),
    txt(item.uf),
    txt(fonte),
    txt(campo, { wrap: true }),
    typeof valor === 'number' ? num(valor, formatoDoValor(unidade)) : txt(valor, { wrap: true }),
    txt(unidade),
    celulaDeStatus(status),
    txt(motivo, { wrap: true }),
    txt(referencia, { wrap: true }),
    txt(descricao, { wrap: true }),
    txt(coleta),
    txt(urlSegura(url)),
  ];
}

/** Linhas da conferencia manual do Transferegov na aba Detalhes (independem de o municipio ter sido consultado). */
function linhasManuaisDoDetalhe(item, opcoes) {
  const m = conferenciaManual(opcoes, item.codigoIbge);
  const fonte = 'Transferegov (conferência manual)';
  const descricao = m.dados?.fonteConsultada ?? 'Registrada à mão neste aplicativo; o aplicativo não consulta o Transferegov.';
  const referencia = m.dados?.dataConferencia ? `Conferido em ${m.dados.dataConferencia} por ${m.dados.responsavel}` : null;
  const motivoSemRegistro = 'Sem conferência registrada. Isso não significa ausência de irregularidade.';
  const conferido = m.situacao !== 'nao_conferido';
  const motivoDaSituacao = !conferido
    ? motivoSemRegistro
    : m.situacao === 'nao_foi_possivel_confirmar'
      ? `Motivo informado: ${m.dados.motivoNaoConfirmado}`
      : avisoDeConferenciaAntiga(m);
  const quantidade = m.dados?.quantidadeOcorrencias ?? null;
  const url = m.dados?.urlDaFonte;
  return [
    // Sem registro, o valor fica VAZIO (nao se escreve "nao conferido" como se fosse um dado coletado).
    linhaDoDetalhe(item, fonte, 'Situação da conferência', conferido ? m.rotulo : null, null, conferido ? 'ok' : 'pendente', motivoDaSituacao, referencia, descricao, m.registradoEm, url),
    linhaDoDetalhe(item, fonte, 'Quantidade de ocorrências informada', quantidade, null, quantidade === null ? 'pendente' : 'ok', quantidade === null ? (conferido ? 'Nenhuma quantidade informada.' : motivoSemRegistro) : null, referencia, descricao, m.registradoEm, url),
  ];
}

function abaDetalhes(lote, resultados, opcoes) {
  const linhas = [];
  for (const item of lote.itens) {
    const resultado = resultados[item.codigoIbge];
    if (item.estado !== 'concluido' || !resultado) {
      linhas.push(
        linhaDoDetalhe(item, '(município inteiro)', '(não consultado)', null, null, item.estado === 'erro' ? 'erro' : 'cancelado', observacaoDoLote(item), null, null, null, null),
        ...linhasManuaisDoDetalhe(item, opcoes)
      );
      continue;
    }
    for (const bloco of resultado.blocos) {
      if (!bloco.campos?.length) {
        // Fonte que falhou inteira: uma linha com o motivo, para nada sumir em silencio.
        linhas.push(
          linhaDoDetalhe(item, bloco.titulo, '(fonte inteira)', null, null, bloco.status, bloco.motivo ?? 'Sem campos retornados.', null, null, null, null)
        );
        continue;
      }
      for (const campo of bloco.campos) {
        linhas.push(
          linhaDoDetalhe(
            item,
            bloco.titulo,
            campo.rotulo,
            campo.status === 'ok' ? campo.valor : null,
            campo.unidade,
            campo.status,
            campo.status === 'ok' ? null : campo.motivo,
            campo.referencia,
            campo.fonte,
            campo.dataColeta,
            campo.urlOrigem
          )
        );
      }
    }
    linhas.push(...linhasManuaisDoDetalhe(item, opcoes));
  }
  return aba(NOMES_DAS_ABAS.detalhes, COLUNAS_DOS_DETALHES, linhas, { stickyColumnsCount: 2 });
}

// ------------------------------------------------------------- CAUC itens
const COLUNAS_DOS_ITENS_DO_CAUC = [
  { titulo: 'Código IBGE', largura: 12 },
  { titulo: 'Município', largura: 26 },
  { titulo: 'UF', largura: 6 },
  { titulo: 'Item do extrato', largura: 10 },
  { titulo: 'Grupo', largura: 40 },
  { titulo: 'Requisito', largura: 70 },
  { titulo: 'Valor original no CAUC', largura: 16 },
  { titulo: 'Tipo de valor', largura: 22 },
  { titulo: 'Data de validade', largura: 14 },
  { titulo: 'Validade já passada na data da pesquisa', largura: 18 },
  { titulo: 'Data da pesquisa', largura: 14 },
  { titulo: 'Arquivo atualizado em (CKAN)', largura: 26 },
  { titulo: 'Coleta do arquivo (UTC, ISO 8601)', largura: 26 },
  { titulo: 'URL do arquivo', largura: 60 },
  { titulo: 'Motivo (se indisponível)', largura: 60 },
];

const ROTULO_DO_TIPO_DE_VALOR = {
  'data-de-validade': 'data de validade',
  'sem-comprovacao': 'sem comprovação ("!")',
  desabilitado: 'desabilitado',
  vazio: 'vazio',
  'valor-nao-reconhecido': 'valor não reconhecido',
};

function abaCaucItens(lote, resultados) {
  const linhas = [];
  for (const item of lote.itens) {
    const c = contextoDoMunicipio(item, resultados[item.codigoIbge]);
    const cauc = concluido(c) ? c.bruto('cauc') : null;
    const base = [txt(item.codigoIbge), txt(item.nome), txt(item.uf)];
    if (cauc?.status === 'ok') {
      for (const i of cauc.itens ?? []) {
        linhas.push([
          ...base,
          txt(i.item),
          txt(i.grupo, { wrap: true }),
          txt(i.descricao, { wrap: true }),
          txt(i.valorOriginal),
          txt(ROTULO_DO_TIPO_DE_VALOR[i.situacao] ?? i.situacao),
          dataUtc(i.dataDeValidade),
          i.validadeJaPassada === true ? txt('Sim') : i.validadeJaPassada === false ? txt('Não') : null,
          dataUtc(cauc.dataDaPesquisa),
          txt(cauc.dataArquivo),
          txt(cauc.dataColeta),
          txt(urlSegura(cauc.urlRecurso)),
          null,
        ]);
      }
    } else {
      // Sem dados do CAUC para este municipio: uma linha com o motivo (nada de itens inventados).
      const motivo = concluido(c)
        ? cauc?.motivo ?? c.bloco('cauc')?.motivo ?? 'CAUC indisponível.'
        : observacaoDoLote(item);
      linhas.push([...base, txt('(todos)'), null, null, null, txt('indisponível'), null, null, null, null, txt(cauc?.dataColeta ?? null), txt(urlSegura(cauc?.urlRecurso)), txt(motivo, { wrap: true })]);
    }
  }
  return aba(NOMES_DAS_ABAS.caucItens, COLUNAS_DOS_ITENS_DO_CAUC, linhas, { stickyColumnsCount: 2 });
}

// ------------------------------------------- Transferegov (manual) e Rotas
// Estas abas mostram SO o que uma pessoa registrou a mao no aplicativo (etapa 5). O aplicativo
// nao consulta o Transferegov e o CAUC nao preenche nada aqui. Sem registro = "nao conferido".
const NOTA_SEM_CONFERENCIA =
  'Sem conferência registrada. Isso não significa ausência de irregularidade. O aplicativo não consulta o Transferegov e o CAUC não preenche esta lacuna.';
const NOTA_COM_CONFERENCIA =
  'Informado manualmente por uma pessoa; o aplicativo não consultou o Transferegov. O CAUC não preenche esta aba.';

const COLUNAS_DO_TRANSFEREGOV = [
  { titulo: 'Código IBGE', largura: 12 },
  { titulo: 'Município', largura: 26 },
  { titulo: 'UF', largura: 6 },
  { titulo: 'Situação da conferência', largura: 28 },
  { titulo: 'Ocorrências informadas (qtd.)', largura: 16 },
  { titulo: 'Ocorrências listadas (aba ao lado)', largura: 16 },
  { titulo: 'Fonte ou página consultada', largura: 36 },
  { titulo: 'URL da fonte', largura: 44 },
  { titulo: 'Data da conferência', largura: 16 },
  { titulo: 'Responsável (autodeclarado)', largura: 22 },
  { titulo: 'Motivo de não ter confirmado', largura: 40 },
  { titulo: 'Observações', largura: 40 },
  { titulo: 'Registrado em (UTC, ISO 8601)', largura: 26 },
  { titulo: 'Versão do registro', largura: 10 },
  { titulo: 'Aviso', largura: 44 },
  { titulo: 'Nota', largura: 60 },
];

function abaTransferegov(lote, resultados, opcoes) {
  const linhas = lote.itens.map((item) => {
    const m = contextoDoMunicipio(item, resultados[item.codigoIbge], opcoes).manual;
    const d = m.dados;
    return [
      txt(item.codigoIbge),
      txt(item.nome),
      txt(item.uf),
      celulaDaConferencia(m),
      num(d?.quantidadeOcorrencias, '0'), // 0 so existe quando a pessoa confirmou "sem ocorrencia"; senao, vazio
      d ? num(d.ocorrencias?.length ?? 0, '0') : null,
      txt(d?.fonteConsultada, { wrap: true }),
      txt(urlSegura(d?.urlDaFonte)),
      dataUtc(d?.dataConferencia),
      txt(d?.responsavel),
      txt(d?.motivoNaoConfirmado, { wrap: true }),
      txt(d?.observacoes, { wrap: true }),
      txt(m.registradoEm),
      d && m.versao !== null ? num(m.versao, '0') : null,
      txt(avisoDeConferenciaAntiga(m), { wrap: true }),
      txt(d ? NOTA_COM_CONFERENCIA : NOTA_SEM_CONFERENCIA, { wrap: true }),
    ];
  });
  return aba(NOMES_DAS_ABAS.transferegov, COLUNAS_DO_TRANSFEREGOV, linhas, { stickyColumnsCount: 2 });
}

const COLUNAS_DAS_OCORRENCIAS_DO_TRANSFEREGOV = [
  { titulo: 'Código IBGE', largura: 12 },
  { titulo: 'Município', largura: 26 },
  { titulo: 'UF', largura: 6 },
  { titulo: 'Nº', largura: 5 },
  { titulo: 'Tipo', largura: 30 },
  { titulo: 'Descrição', largura: 60 },
  { titulo: 'Data de início', largura: 14 },
  { titulo: 'Data de fim', largura: 14 },
  { titulo: 'Situação da ocorrência', largura: 18 },
  { titulo: 'Situação da conferência', largura: 26 },
  { titulo: 'Data da conferência', largura: 16 },
  { titulo: 'Responsável (autodeclarado)', largura: 22 },
  { titulo: 'Fonte ou página consultada', largura: 36 },
  { titulo: 'URL da fonte', largura: 44 },
];

/** Uma linha por ocorrencia listada a mao. Municipios sem ocorrencias listadas nao geram linha. */
function abaOcorrenciasDoTransferegov(lote, resultados, opcoes) {
  const linhas = [];
  for (const item of lote.itens) {
    const m = contextoDoMunicipio(item, resultados[item.codigoIbge], opcoes).manual;
    (m.dados?.ocorrencias ?? []).forEach((o, i) => {
      linhas.push([
        txt(item.codigoIbge),
        txt(item.nome),
        txt(item.uf),
        num(i + 1, '0'),
        txt(o.tipo, { wrap: true }),
        txt(o.descricao, { wrap: true }),
        dataUtc(o.dataInicio),
        dataUtc(o.dataFim),
        txt(o.situacaoDaOcorrencia),
        celulaDaConferencia(m),
        dataUtc(m.dados.dataConferencia),
        txt(m.dados.responsavel),
        txt(m.dados.fonteConsultada, { wrap: true }),
        txt(urlSegura(m.dados.urlDaFonte)),
      ]);
    });
  }
  return aba(NOMES_DAS_ABAS.transferegovOcorrencias, COLUNAS_DAS_OCORRENCIAS_DO_TRANSFEREGOV, linhas, { stickyColumnsCount: 2 });
}

// ------------------------------------------------------------------- Rotas
// A aba "Rotas" NAO tem nenhum valor do Google: os termos do Google Maps Platform nao permitem guardar nem exportar
// distancias (Termos de Servico 3.2.3(a)/(b)). As distancias existem SO na tela da aplicacao ("Rotas ate a capital").
// A aba traz apenas a capital de destino (lista fixa do IBGE) e a explicacao. A coluna de distancia fica sempre vazia.
const EXPLICACAO_DAS_ROTAS =
  'As distâncias até a capital são consultadas pelo Google Maps somente na tela da aplicação (painel "Rotas até a capital"). ' +
  'Os termos do Google Maps Platform não permitem guardar nem exportar esses valores; esta coluna fica vazia de propósito.';

const COLUNAS_DAS_ROTAS = [
  { titulo: 'Código IBGE', largura: 12 },
  { titulo: 'Município', largura: 26 },
  { titulo: 'UF', largura: 6 },
  { titulo: 'Capital de destino', largura: 22 },
  { titulo: 'Código IBGE da capital', largura: 14 },
  { titulo: 'Situação', largura: 40 },
  { titulo: 'Distância rodoviária até a capital (km)', largura: 18 },
  { titulo: 'Explicação', largura: 90 },
];

/** Situacao textual das rotas de um municipio (sem nenhum valor do Google). */
function situacaoDasRotas(item) {
  const capital = capitalDaUf(item.uf);
  if (!capital) return { capital: null, texto: 'sem capital estadual cadastrada para esta UF' };
  if (ehCapitalEstadual(item.codigoIbge)) return { capital, texto: 'não se aplica (o município é a própria capital)' };
  return { capital, texto: 'não exportado: consulta disponível só na tela' };
}

function abaRotas(lote) {
  const linhas = lote.itens.map((item) => {
    const { capital, texto } = situacaoDasRotas(item);
    return [
      txt(item.codigoIbge),
      txt(item.nome),
      txt(item.uf),
      txt(capital?.nome),
      txt(capital?.codigoIbge),
      celulaDeStatus('pendente', texto),
      null, // distancia: SEMPRE vazia (termos do Google)
      txt(EXPLICACAO_DAS_ROTAS, { wrap: true }),
    ];
  });
  return aba(NOMES_DAS_ABAS.rotas, COLUNAS_DAS_ROTAS, linhas, { stickyColumnsCount: 2 });
}

// --------------------------------------------------------- Fontes e notas
function abaNotas(lote, resultados, opcoes) {
  const agora = opcoes.agora ?? new Date();
  const rotulo = (t) => txt(t, { fontWeight: 'bold', wrap: true });
  const secao = (t) => [txt(t, { fontWeight: 'bold', backgroundColor: COR.pendente }), txt(null), txt(null), txt(null), txt(null), txt(null), txt(null), txt(null)];
  const par = (a, b) => [rotulo(a), txt(b, { wrap: true })];

  const concluidos = lote.itens.filter((i) => i.estado === 'concluido');
  const primeiro = concluidos.map((i) => resultados[i.codigoIbge]).find(Boolean);
  const bruto = (id) => primeiro?.blocos?.find((b) => b.id === id)?.bruto ?? null;
  const capag = bruto('capag');
  const cauc = bruto('cauc');
  const transferencias = bruto('ibge')?.indicadores?.percentualTransferenciasCorrentes ?? null;
  const arquivos = lote.arquivosNacionais ?? {};
  const conferencias = lote.itens.map((i) => conferenciaManual(opcoes, i.codigoIbge));

  const linhas = [
    secao('Exportação'),
    par('Aplicação', `Consulta de prefeituras${opcoes.versaoDoApp ? ` (versão ${opcoes.versaoDoApp})` : ''}`),
    par('Exportado em (UTC, ISO 8601)', agora.toISOString()),
    par('Exportado em (hora local do computador)', agora.toLocaleString('pt-BR')),
    par('Dados enviados a serviços externos nesta exportação', 'Nenhum. O arquivo é gerado localmente; as fontes públicas foram consultadas antes, só com o código do município.'),
    [null],
    secao('Lote consultado'),
    par('Identificador do lote', lote.id),
    par('Estado do lote', TEXTO_DO_STATUS[lote.estado] ?? lote.estado),
    par('Criado em (UTC)', lote.criadoEm),
    par('Concluído em (UTC)', lote.concluidoEm),
    par('Municípios no lote', String(lote.total)),
    par('Consultados com sucesso', String(concluidos.length)),
    par('Com erro', String(lote.itens.filter((i) => i.estado === 'erro').length)),
    par('Cancelados antes de serem consultados', String(lote.itens.filter((i) => i.estado === 'cancelado').length)),
    par('Com alguma fonte indisponível', String(lote.comAlgumaFonteIndisponivel ?? 0)),
    [null],
    secao('Fontes usadas (a referência de cada dado varia por município; veja as abas Detalhes e CAUC itens)'),
    par('IBGE — cadastro e população', 'IBGE: API de Localidades e tabela SIDRA 6579 (estimativas de população).'),
    par(
      'IBGE — Transferências correntes (indicador A)',
      transferencias?.rotulo
        ? `"${transferencias.rotulo}", ano ${transferencias.anoReferencia}. CALCULADO aqui (a API do IBGE não fornece o percentual pronto para ${transferencias.anoReferencia}): ${transferencias.formula}. ` +
          `Numerador: IBGE, Finanças públicas (pesquisa ${transferencias.pesquisa}), indicador ${transferencias.componentes?.numerador?.indicador} "${transferencias.componentes?.numerador?.rotulo}". ` +
          `Denominador: indicador ${transferencias.componentes?.denominador?.indicador} "${transferencias.componentes?.denominador?.rotulo}". ` +
          'Origem dos dados: Siconfi/Finbra (Tesouro Nacional), repassados pelo IBGE. Sem dado do ano de referência, a célula fica vazia: não se usa o valor de outro ano. O código do município na API tem 6 dígitos; a URL exata de cada município está na aba Detalhes.'
        : null
    ),
    par('IBGE — indicador B', '"Percentual das receitas oriundas de fontes externas" segue PENDENTE e independente do indicador A: não tem coluna nesta planilha e não é preenchido com o valor do A.'),
    par('Siconfi — RGF', 'Tesouro Nacional, Siconfi (RGF Anexos 01 e 02). O período (quadrimestre) pode variar entre municípios; cada campo traz o seu.'),
    par('CAPAG — recurso', capag?.nomeDoRecurso ?? null),
    par('CAPAG — referência do arquivo / ano-base', capag?.status === 'ok' ? `${capag.referenciaArquivo} / ${capag.exercicioOuAnoBase}` : null),
    par('CAPAG — arquivo coletado em (UTC)', arquivos.capag?.coletadoEm ?? capag?.dataColeta ?? null),
    par('CAPAG — URL do arquivo', urlSegura(capag?.urlRecurso)),
    par('CAUC — recurso', cauc?.nomeDoRecurso ?? null),
    par('CAUC — data da pesquisa (dentro do arquivo)', cauc?.status === 'ok' ? cauc.dataDaPesquisaTexto : null),
    par('CAUC — arquivo atualizado em (CKAN)', cauc?.dataArquivo ?? null),
    par('CAUC — arquivo coletado em (UTC)', arquivos.cauc?.coletadoEm ?? cauc?.dataColeta ?? null),
    par('CAUC — URL do arquivo', urlSegura(cauc?.urlRecurso)),
    [null],
    secao('Avisos'),
    par('Células vazias', 'Célula vazia significa "sem valor" (indisponível ou pendente), nunca zero. O motivo está na coluna ao lado ou na aba Detalhes.'),
    par('Status', 'ok = valor obtido; parcial = alguns campos da fonte indisponíveis; indisponível = a fonte não devolveu valor seguro; pendente = ainda sem fonte automatizada; cancelado/erro = município não consultado.'),
    par('CAUC', 'Os dados abertos do CAUC não substituem o extrato diário do sistema. Cada item mostra a data de validade da informação ("!" = o CAUC não obteve a comprovação; "Desabilitado" = item indisponível na data da consulta). Esta planilha NÃO conclui "regular" ou "irregular".'),
    par('CAPAG', 'É a capacidade de pagamento. Não indica irregularidade nem inadimplência.'),
    par('Siconfi', 'DCL/RCL calculado (DCL ÷ RCL × 100) e DCL/RCL ajustada (linha oficial) são índices distintos e nunca se substituem.'),
    par('Transferegov', 'Nenhuma fonte aberta publica as ocorrências por município, e este aplicativo não consulta o Transferegov. As abas "Transferegov (manual)" e "Transferegov ocorrências" mostram só o que uma pessoa registrou à mão; sem registro, o município aparece como "não conferido" (isso não significa ausência de irregularidade). O CAUC não preenche essas abas.'),
    par('Rotas', 'As distâncias até a capital são consultadas pelo Google Maps somente na tela da aplicação. Os termos do Google Maps Platform não permitem guardar nem exportar esses valores; por isso a aba "Rotas" não contém distância nem duração, só a capital de destino e esta explicação. Os pontos usados na consulta (sede e capital) vêm do IBGE, "Localidades do Brasil 2022", e a sede é o ponto da localidade, não necessariamente o endereço da prefeitura.'),
    par('Unidades sem prefeitura', 'Brasília (5300108) e Fernando de Noronha (2605459) não são consultadas.'),
    [null],
    secao('Conferência manual do Transferegov'),
    par('Origem dos dados', 'Registrados à mão por pessoas neste aplicativo (arquivo local dados/transferegov-manual.json). O responsável é autodeclarado: o aplicativo não tem login. Esta planilha é uma fotografia da conferência vigente de cada município na hora da exportação; o histórico de revisões fica só no arquivo local.'),
    par('Municípios por situação', Object.values(ROTULOS_DOS_ESTADOS).map((rotuloDoEstado) => `${rotuloDoEstado}: ${conferencias.filter((m) => m.rotulo === rotuloDoEstado).length}`).join('; ')),
    par('Conferências antigas', `${conferencias.filter((m) => m.antiga).length} município(s) com conferência de mais de ${LIMITES.diasParaConferenciaAntiga} dias. É só um aviso visual: não altera o estado e não indica regularidade nem irregularidade.`),
    par('Dados pessoais nos textos livres', 'Na tela, os campos de texto livre da conferência (responsável, fonte, endereço da página, observações, tipo e descrição das ocorrências e os motivos) trazem um aviso para não registrar dados pessoais de terceiros nem dados sensíveis desnecessários. O aviso só orienta: não bloqueia o preenchimento e não altera registros gravados antes dele.'),
    [null],
    secao('Municípios do lote'),
    linhaDeCabecalho(['Código IBGE', 'Município', 'UF', 'Situação', 'Duração (s)', 'Início (UTC)', 'Fim (UTC)', 'Observação']),
    ...lote.itens.map((i) => [
      txt(i.codigoIbge),
      txt(i.nome),
      txt(i.uf),
      celulaDeStatus(i.estado),
      num(typeof i.duracaoMs === 'number' ? Math.round(i.duracaoMs / 100) / 10 : null, '0.0'),
      txt(i.iniciadoEm),
      txt(i.concluidoEm),
      txt(observacaoDoLote(i), { wrap: true }),
    ]),
  ];

  return {
    sheet: NOMES_DAS_ABAS.notas,
    columns: [{ width: 44 }, { width: 80 }, { width: 8 }, { width: 14 }, { width: 12 }, { width: 26 }, { width: 26 }, { width: 50 }],
    data: linhas,
  };
}

// ------------------------------------------------------------------ API
/**
 * Monta as abas do arquivo a partir de um lote terminado.
 *
 * @param {object} lote  snapshot do lote (src/app/lote.js)
 * @param {Record<string, object>} resultados  resultado completo por codigo IBGE (consolidar.js)
 * @param {{ versaoDoApp?: string, agora?: Date, manuais?: Record<string, { situacao: string, versao: number, registradoEm: string, dados: object }> }} [opcoes]
 *   `manuais`: conferencia manual VIGENTE por codigo (so os municipios que tem uma). Ausente = "nao conferido".
 * @returns {{ abas: object[], contagens: Record<string, number> }}
 */
export function montarPlanilhas(lote, resultados = {}, opcoes = {}) {
  const abas = [
    abaResumo(lote, resultados, opcoes),
    abaDetalhes(lote, resultados, opcoes),
    abaCaucItens(lote, resultados),
    abaTransferegov(lote, resultados, opcoes),
    abaOcorrenciasDoTransferegov(lote, resultados, opcoes),
    abaRotas(lote),
    abaNotas(lote, resultados, opcoes),
  ];
  const contagens = Object.fromEntries(abas.map((a) => [a.sheet, a.data.length - 1]));
  return { abas, contagens };
}

/** Entrega as abas a biblioteca (write-excel-file 4.1.1, fixa) e devolve os bytes do .xlsx. */
export async function gerarBuffer(abas) {
  const { default: escrever } = await import('write-excel-file/node');
  return escrever(abas, { fontFamily: 'Calibri', fontSize: 11 }).toBuffer();
}
