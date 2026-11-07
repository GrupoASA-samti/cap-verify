/**
 * Modelo e validacao da CONFERENCIA MANUAL do Transferegov (etapa 5).
 *
 * Nao existe conector automatico do Transferegov: estes dados sao informados por uma
 * pessoa que conferiu a fonte. Tudo aqui e puro (sem disco, sem rede).
 *
 * REGRAS (ver docs/app-web-etapa-05.md):
 *   - Quatro estados. "nao_conferido" e o PADRAO (ausencia de registro). Campo vazio
 *     NUNCA vira "sem irregularidade": omitir a situacao e erro.
 *   - conferido_sem_ocorrencia: exige fonte, data da conferencia e responsavel; a
 *     quantidade fica gravada como 0 SOMENTE por essa confirmacao explicita; proibe
 *     lista de ocorrencias.
 *   - conferido_com_ocorrencia: exige fonte, data e responsavel, e quantidade >= 1 OU
 *     pelo menos 1 ocorrencia listada.
 *   - nao_foi_possivel_confirmar: exige motivo, data e responsavel; proibe quantidade e
 *     ocorrencias (para nao haver contradicao).
 *   - "Retirar a conferencia" = situacao "nao_conferido" com responsavel e motivo da
 *     alteracao; o historico e preservado (nao existe exclusao real).
 *   - Esquema estrito: so campos conhecidos; tipos, tamanhos e datas conferidos; URL so
 *     https, sem credenciais. O servidor decide; a tela apenas espelha.
 */

export const ESTADOS = Object.freeze({
  NAO_CONFERIDO: 'nao_conferido',
  SEM_OCORRENCIA: 'conferido_sem_ocorrencia',
  COM_OCORRENCIA: 'conferido_com_ocorrencia',
  NAO_CONFIRMADO: 'nao_foi_possivel_confirmar',
});

export const ROTULOS_DOS_ESTADOS = Object.freeze({
  nao_conferido: 'não conferido',
  conferido_sem_ocorrencia: 'conferido sem ocorrência',
  conferido_com_ocorrencia: 'conferido com ocorrência',
  nao_foi_possivel_confirmar: 'não foi possível confirmar',
});

export const SITUACOES_DA_OCORRENCIA = Object.freeze(['vigente', 'encerrada', 'desconhecida']);

export const LIMITES = Object.freeze({
  responsavel: { min: 2, max: 80 },
  fonte: { min: 3, max: 200 },
  url: { max: 500 },
  tipo: { max: 80 },
  descricao: { max: 1000 },
  observacoes: { max: 2000 },
  motivo: { min: 3, max: 500 },
  quantidadeMaxima: 9999,
  ocorrenciasMaximas: 50,
  revisoesMaximas: 1000,
  diasParaConferenciaAntiga: 30,
  primeiroAnoDeOcorrencia: 1990,
});

const CAMPOS_DA_ENTRADA = new Set([
  'situacao', 'quantidadeOcorrencias', 'ocorrencias', 'fonteConsultada', 'urlDaFonte',
  'dataConferencia', 'responsavel', 'motivoNaoConfirmado', 'observacoes', 'motivoDaAlteracao',
]);
const CAMPOS_DA_OCORRENCIA = new Set(['tipo', 'descricao', 'dataInicio', 'dataFim', 'situacaoDaOcorrencia']);

const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u009F​-‏‪-‮⁠-⁤﻿]/g;

/** Data local (do computador) no formato AAAA-MM-DD. */
export function dataLocalIso(data = new Date()) {
  const dois = (n) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;
}

/** true se for uma data real no formato AAAA-MM-DD (rejeita 2026-02-30). */
export function dataIsoValida(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto ?? ''));
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Dias inteiros entre duas datas AAAA-MM-DD (b - a). */
export function diasEntre(a, b) {
  const t = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 86_400_000);
}

/**
 * Normaliza um texto: Unicode NFC, remove caracteres de controle e invisiveis de direcao,
 * apara as pontas. Em linha unica, quebras de linha e espacos repetidos viram um espaco.
 */
export function limparTexto(valor, { multilinha = false } = {}) {
  let t = String(valor).normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROLE, '');
  if (multilinha) t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  else t = t.replace(/\s+/g, ' ');
  return t.trim();
}

/** Valida e normaliza uma URL: so https, sem usuario/senha, com dominio. Devolve a URL ou null. */
export function validarUrlHttps(texto) {
  if (typeof texto !== 'string' || /[\s\u0000-\u001F\u007F]/.test(texto)) return null;
  let url;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return null;
  return url.href.length <= LIMITES.url.max ? url.href : null;
}

const vazio = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/**
 * Valida uma entrada de conferencia.
 *
 * @param {unknown} entrada objeto vindo do cliente (ou do arquivo, na releitura)
 * @param {{ hojeIso?: string, anoMaximoDeOcorrencia?: number }} [opcoes]
 * @returns {{ ok: true, valor: { acao: 'registrar'|'retirar', dados: object|null, responsavel: string, motivoDaAlteracao: string|null }, avisos: string[] }
 *          | { ok: false, erros: Array<{ campo: string, mensagem: string }> }}
 */
export function validarEntrada(entrada, { hojeIso = dataLocalIso(), anoMaximoDeOcorrencia } = {}) {
  const erros = [];
  const avisos = [];
  const erro = (campo, mensagem) => erros.push({ campo, mensagem });

  if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada)) {
    return { ok: false, erros: [{ campo: '(entrada)', mensagem: 'A conferência deve ser um objeto.' }] };
  }
  const anoMaximo = anoMaximoDeOcorrencia ?? Number(hojeIso.slice(0, 4)) + 1;

  for (const chave of Object.keys(entrada)) {
    if (!CAMPOS_DA_ENTRADA.has(chave)) erro(chave, 'Campo desconhecido.');
  }

  // ---- helpers de leitura tipada (nunca converte tipos silenciosamente)
  const texto = (campo, valor, { min = 0, max, multilinha = false, rotulo }) => {
    if (vazio(valor)) return null;
    if (typeof valor !== 'string') {
      erro(campo, `${rotulo} deve ser um texto.`);
      return null;
    }
    const limpo = limparTexto(valor, { multilinha });
    if (limpo === '') return null;
    if (limpo.length < min) erro(campo, `${rotulo} deve ter pelo menos ${min} caracteres.`);
    else if (limpo.length > max) erro(campo, `${rotulo} deve ter no máximo ${max} caracteres.`);
    return limpo;
  };

  const situacao = entrada.situacao;
  if (situacao === undefined || situacao === null || situacao === '') {
    erro('situacao', 'Escolha a situação da conferência. Um campo vazio não significa "sem irregularidade".');
  } else if (!Object.values(ESTADOS).includes(situacao)) {
    erro('situacao', 'Situação inválida.');
  }
  const estado = Object.values(ESTADOS).includes(situacao) ? situacao : null;

  const responsavel = texto('responsavel', entrada.responsavel, { ...LIMITES.responsavel, rotulo: 'O responsável' });
  const motivoDaAlteracao = texto('motivoDaAlteracao', entrada.motivoDaAlteracao, { ...LIMITES.motivo, rotulo: 'O motivo da alteração' });
  const fonte = texto('fonteConsultada', entrada.fonteConsultada, { ...LIMITES.fonte, rotulo: 'A fonte ou página consultada' });
  const motivo = texto('motivoNaoConfirmado', entrada.motivoNaoConfirmado, { ...LIMITES.motivo, multilinha: true, rotulo: 'O motivo de não ter confirmado' });
  const observacoes = texto('observacoes', entrada.observacoes, { max: LIMITES.observacoes.max, multilinha: true, rotulo: 'As observações' });

  let urlDaFonte = null;
  if (!vazio(entrada.urlDaFonte)) {
    urlDaFonte = typeof entrada.urlDaFonte === 'string' ? validarUrlHttps(entrada.urlDaFonte.trim()) : null;
    if (urlDaFonte === null) erro('urlDaFonte', 'A URL deve começar com https://, ter um domínio, não ter usuário nem senha e ter até 500 caracteres.');
  }

  let dataConferencia = null;
  if (!vazio(entrada.dataConferencia)) {
    if (typeof entrada.dataConferencia !== 'string' || !dataIsoValida(entrada.dataConferencia)) {
      erro('dataConferencia', 'Data da conferência inválida (use uma data real, AAAA-MM-DD).');
    } else if (entrada.dataConferencia > hojeIso) {
      erro('dataConferencia', 'A data da conferência não pode estar no futuro.');
    } else {
      dataConferencia = entrada.dataConferencia;
    }
  }

  let quantidade = null;
  const quantidadeInformada = entrada.quantidadeOcorrencias !== undefined && entrada.quantidadeOcorrencias !== null && entrada.quantidadeOcorrencias !== '';
  if (quantidadeInformada) {
    const q = entrada.quantidadeOcorrencias;
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 0 || q > LIMITES.quantidadeMaxima) {
      erro('quantidadeOcorrencias', `A quantidade deve ser um número inteiro de 0 a ${LIMITES.quantidadeMaxima}.`);
    } else {
      quantidade = q;
    }
  }

  // ---- ocorrencias
  const ocorrencias = [];
  if (entrada.ocorrencias !== undefined && entrada.ocorrencias !== null) {
    if (!Array.isArray(entrada.ocorrencias)) {
      erro('ocorrencias', 'As ocorrências devem ser uma lista.');
    } else if (entrada.ocorrencias.length > LIMITES.ocorrenciasMaximas) {
      erro('ocorrencias', `No máximo ${LIMITES.ocorrenciasMaximas} ocorrências.`);
    } else {
      entrada.ocorrencias.forEach((o, i) => {
        const c = (campo) => `ocorrencias[${i}].${campo}`;
        if (o === null || typeof o !== 'object' || Array.isArray(o)) {
          erro(`ocorrencias[${i}]`, 'Cada ocorrência deve ser um objeto.');
          return;
        }
        for (const chave of Object.keys(o)) if (!CAMPOS_DA_OCORRENCIA.has(chave)) erro(c(chave), 'Campo desconhecido.');
        const tipo = texto(c('tipo'), o.tipo, { max: LIMITES.tipo.max, rotulo: 'O tipo' });
        const descricao = texto(c('descricao'), o.descricao, { max: LIMITES.descricao.max, multilinha: true, rotulo: 'A descrição' });
        if (tipo === null && descricao === null) erro(`ocorrencias[${i}]`, 'Informe ao menos o tipo ou a descrição da ocorrência.');

        const dataDaOcorrencia = (campo, valor) => {
          if (vazio(valor)) return null;
          if (typeof valor !== 'string' || !dataIsoValida(valor)) {
            erro(c(campo), 'Data inválida (use uma data real, AAAA-MM-DD).');
            return null;
          }
          const ano = Number(valor.slice(0, 4));
          if (ano < LIMITES.primeiroAnoDeOcorrencia || ano > anoMaximo) {
            erro(c(campo), `O ano deve estar entre ${LIMITES.primeiroAnoDeOcorrencia} e ${anoMaximo}.`);
            return null;
          }
          return valor;
        };
        const dataInicio = dataDaOcorrencia('dataInicio', o.dataInicio);
        const dataFim = dataDaOcorrencia('dataFim', o.dataFim);
        if (dataInicio && dataFim && dataFim < dataInicio) erro(c('dataFim'), 'A data de fim não pode ser anterior à data de início.');

        let situacaoDaOcorrencia = 'desconhecida';
        if (!vazio(o.situacaoDaOcorrencia)) {
          if (!SITUACOES_DA_OCORRENCIA.includes(o.situacaoDaOcorrencia)) erro(c('situacaoDaOcorrencia'), 'Situação da ocorrência inválida (vigente, encerrada ou desconhecida).');
          else situacaoDaOcorrencia = o.situacaoDaOcorrencia;
        }
        if (situacaoDaOcorrencia === 'vigente' && dataFim) avisos.push(`Ocorrência ${i + 1}: marcada como vigente mas tem data de fim.`);

        ocorrencias.push({ tipo, descricao, dataInicio, dataFim, situacaoDaOcorrencia });
      });
    }
  }

  // ---- regras por estado
  const exige = (campo, valor, mensagem) => {
    if (vazio(valor) && !erros.some((e) => e.campo === campo)) erro(campo, mensagem);
  };
  const proibe = (campo, valor, mensagem) => {
    if (!vazio(valor)) erro(campo, mensagem);
  };

  if (estado === ESTADOS.NAO_CONFERIDO) {
    exige('responsavel', responsavel, 'Informe quem está retirando a conferência.');
    exige('motivoDaAlteracao', motivoDaAlteracao, 'Informe o motivo de retirar a conferência.');
    for (const [campo, valor] of [
      ['quantidadeOcorrencias', quantidadeInformada ? entrada.quantidadeOcorrencias : null], ['ocorrencias', entrada.ocorrencias],
      ['fonteConsultada', entrada.fonteConsultada], ['urlDaFonte', entrada.urlDaFonte], ['dataConferencia', entrada.dataConferencia],
      ['motivoNaoConfirmado', entrada.motivoNaoConfirmado], ['observacoes', entrada.observacoes],
    ]) proibe(campo, valor, 'Ao retirar a conferência (voltar a "não conferido"), este campo deve ficar vazio.');
  } else if (estado) {
    proibe('motivoDaAlteracao', motivoDaAlteracao, 'O motivo da alteração só se usa ao retirar a conferência.');
    exige('responsavel', responsavel, 'Informe o responsável pela conferência.');
    exige('dataConferencia', entrada.dataConferencia, 'Informe a data da conferência.');

    if (estado === ESTADOS.SEM_OCORRENCIA) {
      exige('fonteConsultada', fonte, 'Informe a fonte ou página consultada.');
      proibe('ocorrencias', entrada.ocorrencias, '"Conferido sem ocorrência" não pode ter ocorrências listadas.');
      proibe('motivoNaoConfirmado', motivo, 'O motivo de não confirmar só se usa em "não foi possível confirmar".');
      if (quantidade !== null && quantidade !== 0) erro('quantidadeOcorrencias', '"Conferido sem ocorrência" só aceita a quantidade 0 (ou vazia, que será gravada como 0).');
    } else if (estado === ESTADOS.COM_OCORRENCIA) {
      exige('fonteConsultada', fonte, 'Informe a fonte ou página consultada.');
      proibe('motivoNaoConfirmado', motivo, 'O motivo de não confirmar só se usa em "não foi possível confirmar".');
      if (quantidade === 0) erro('quantidadeOcorrencias', '"Conferido com ocorrência" não combina com quantidade 0.');
      if ((quantidade === null || quantidade < 1) && ocorrencias.length === 0 && !erros.some((e) => e.campo === 'quantidadeOcorrencias' || e.campo === 'ocorrencias')) {
        erro('quantidadeOcorrencias', 'Informe a quantidade (1 ou mais) ou liste ao menos uma ocorrência.');
      }
      if (quantidade !== null && ocorrencias.length > 0 && quantidade !== ocorrencias.length) {
        avisos.push(`A quantidade informada (${quantidade}) é diferente do número de ocorrências listadas (${ocorrencias.length}).`);
      }
    } else if (estado === ESTADOS.NAO_CONFIRMADO) {
      exige('motivoNaoConfirmado', motivo, 'Informe o motivo de não ter sido possível confirmar.');
      proibe('quantidadeOcorrencias', quantidadeInformada ? entrada.quantidadeOcorrencias : null, '"Não foi possível confirmar" não pode ter quantidade.');
      proibe('ocorrencias', entrada.ocorrencias, '"Não foi possível confirmar" não pode ter ocorrências listadas.');
    }
  }

  if (erros.length > 0) return { ok: false, erros };

  if (estado === ESTADOS.NAO_CONFERIDO) {
    return { ok: true, valor: { acao: 'retirar', dados: null, responsavel, motivoDaAlteracao }, avisos };
  }

  const dados = {
    situacao: estado,
    quantidadeOcorrencias: estado === ESTADOS.SEM_OCORRENCIA ? 0 : estado === ESTADOS.NAO_CONFIRMADO ? null : quantidade,
    ocorrencias: estado === ESTADOS.COM_OCORRENCIA ? ocorrencias : [],
    fonteConsultada: fonte,
    urlDaFonte,
    dataConferencia,
    responsavel,
    motivoNaoConfirmado: estado === ESTADOS.NAO_CONFIRMADO ? motivo : null,
    observacoes,
  };
  return { ok: true, valor: { acao: 'registrar', dados, responsavel, motivoDaAlteracao: null }, avisos };
}
