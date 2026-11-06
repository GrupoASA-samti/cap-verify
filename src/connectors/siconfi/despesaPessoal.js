/**
 * Indicador: percentual de Despesa Total com Pessoal sobre a RCL
 * Ajustada, a partir do RGF-Anexo 01 (Demonstrativo da Despesa com
 * Pessoal).
 *
 * So retorna um valor quando existir EXATAMENTE UMA linha cujo "conta"
 * contem "DESPESA TOTAL COM PESSOAL" e cujo "coluna" contem "RCL
 * AJUSTADA". Fora isso (nenhuma linha, ou mais de uma), retorna status
 * "indisponivel" com a lista de linhas candidatas encontradas no anexo,
 * para conferencia manual - nenhuma formula e presumida.
 */

import { buscarRgfMaisRecente } from './rgf.js';

const NO_ANEXO = 'RGF-Anexo 01';

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * @param {string|number} codigoIbge
 */
export async function buscarPercentualDespesaComPessoal(codigoIbge) {
  const dataColeta = new Date().toISOString();

  let resultado;
  try {
    resultado = await buscarRgfMaisRecente(codigoIbge, NO_ANEXO);
  } catch (erro) {
    return {
      status: 'indisponivel',
      valor: null,
      motivo: `Nao foi possivel obter o ${NO_ANEXO} do RGF: ${erro.message}`,
      exercicio: null,
      periodicidade: null,
      periodo: null,
      fonte: `Siconfi - RGF, ${NO_ANEXO}`,
      dataColeta,
      urlOrigem: null,
    };
  }

  const candidatas = resultado.linhas.filter((linha) => {
    const conta = normalizar(linha.conta);
    const coluna = normalizar(linha.coluna);
    return conta.includes('DESPESA TOTAL COM PESSOAL') && coluna.includes('RCL AJUSTADA');
  });

  const base = {
    exercicio: resultado.periodoEncontrado.anExercicio,
    periodicidade: resultado.periodoEncontrado.inPeriodicidade,
    periodo: resultado.periodoEncontrado.nrPeriodo,
    fonte: `Siconfi - RGF, ${NO_ANEXO}`,
    dataColeta,
    urlOrigem: resultado.url,
  };

  if (candidatas.length !== 1) {
    return {
      ...base,
      status: 'indisponivel',
      valor: null,
      motivo:
        candidatas.length === 0
          ? 'Nenhuma linha com "DESPESA TOTAL COM PESSOAL" em "conta" e "RCL AJUSTADA" em ' +
            '"coluna" foi encontrada no anexo retornado. O rotulo pode ter mudado neste exercicio ' +
            '- confira linhasCandidatas (todas as linhas do anexo) manualmente.'
          : `${candidatas.length} linhas correspondentes foram encontradas (esperava exatamente ` +
            '1) - ambiguo demais para extrair automaticamente. Confira linhasCandidatas.',
      linhasCandidatas: resultado.linhas.map((l) => ({
        conta: l.conta,
        coluna: l.coluna,
        valor: l.valor,
      })),
    };
  }

  const linha = candidatas[0];
  const valorNumerico = Number(linha.valor);

  if (!Number.isFinite(valorNumerico)) {
    return {
      ...base,
      status: 'indisponivel',
      valor: null,
      motivo: `A linha encontrada ("${linha.conta}" / "${linha.coluna}") tem valor nao numerico: ${JSON.stringify(linha.valor)}.`,
      conta: linha.conta,
      coluna: linha.coluna,
    };
  }

  return {
    ...base,
    status: 'ok',
    valor: valorNumerico,
    conta: linha.conta,
    coluna: linha.coluna,
  };
}
