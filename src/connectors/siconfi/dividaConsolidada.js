/**
 * Indicadores de Divida Consolidada, a partir do RGF-Anexo 02
 * (Demonstrativo da Divida Consolidada Liquida).
 *
 * REVISAO 2 (ver docs/etapa-03-siconfi.md): a execucao real mostrou que
 * cada "conta" (DCL, RCL, % AJUSTADA) aparece MAIS DE UMA VEZ no anexo -
 * uma linha por COLUNA de periodo ("SALDO DO EXERCICIO ANTERIOR", "Ate o
 * 1 Quadrimestre", "Ate o 2 Quadrimestre", "Ate o 3 Quadrimestre"). O
 * filtro da revisao 1 exigia exatamente uma linha por conta e por isso
 * sempre caia em "indisponivel" (ambiguo demais). Agora o filtro exige
 * TAMBEM que a coluna bata com o periodo efetivamente consultado
 * (resultado.periodoEncontrado), usando o mesmo exercicio/coluna para
 * DCL e RCL. A regra de so aceitar exatamente uma correspondencia
 * continua valendo - se ainda sobrar mais de uma linha (ou nenhuma)
 * apos esse filtro, o indicador continua indisponivel, sem escolha
 * silenciosa.
 *
 * REVISAO 1 (historico): a primeira versao presumia uma linha oficial
 * separada "% da DCL sobre a RCL (III/RCL)" (sem ajuste), que nao existe
 * no anexo. Desde a revisao 1, dois indicadores SEPARADOS sao retornados:
 *
 *   1. percentualDclSobreRcl - CALCULADO aqui como DCL (III) / RCL (IV)
 *      * 100, a partir das duas linhas brutas (em R$) do anexo, na
 *      coluna do periodo consultado. Nao e um valor que o Siconfi
 *      publique pronto.
 *   2. percentualDclSobreRclAjustada - EXTRAIDO diretamente da linha
 *      oficial "% da DCL sobre a RCL AJUSTADA (III/VI)", tambem na
 *      coluna do periodo consultado, sem nenhum calculo - o valor e
 *      repassado exatamente como a fonte publicou.
 *
 * Os dois nunca se substituem nem se misturam. Nenhum valor negativo e
 * convertido em positivo - o sinal e preservado como veio/foi calculado.
 *
 * Caso real usado como referencia (Taua-CE, exercicio 2026, 2o
 * quadrimestre, fornecido pelo usuario a partir de execucoes reais):
 *   DCL = -55.932.863,00 | RCL = 486.548.617,17 (coluna "Ate o 2 Quadrimestre")
 *   => percentualDclSobreRcl = DCL/RCL*100 ~= -11,50%
 *   linha oficial "% da DCL sobre a RCL AJUSTADA (III/VI)" = -12,30%
 *   (mesma coluna "Ate o 2 Quadrimestre")
 * Os dois valores sao diferentes porque usam denominadores diferentes
 * (RCL "crua" vs RCL ajustada) - este modulo nao presume nem calcula a
 * definicao de RCL ajustada; so repassa o que a propria linha publica.
 *
 * IMPORTANTE: esta revisao nao foi executada por mim (sem acesso a rede
 * neste ambiente). O mapeamento de coluna para periodicidade "S"
 * (semestral) segue o mesmo padrao de nomenclatura da periodicidade "Q"
 * ("Ate o 1 Semestre", "Ate o 2 Semestre") por analogia, mas isso NAO
 * foi confirmado contra uma execucao real - se um municipio semestral
 * for consultado e o rotulo real for diferente, o indicador cai em
 * "indisponivel" com a lista de colunas encontradas, em vez de escolher
 * errado.
 */

import { buscarRgfMaisRecente } from './rgf.js';

const NO_ANEXO = 'RGF-Anexo 02';

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * Normaliza um rotulo de COLUNA para comparacao: alem do que normalizar()
 * ja faz (maiusculas, sem acento), remove indicadores ordinais (º, °, ª),
 * que nao sao removidos pela normalizacao de acentos por nao serem
 * caracteres combinantes, e colapsa espacos. Isso torna a comparacao
 * resistente a qual caractere exato de ordinal a API usa.
 */
function normalizarColuna(texto) {
  return normalizar(texto)
    .replace(/[°ºª]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converte o valor de uma linha do Siconfi para numero. Aceita numero
 * JSON direto (caso mais provavel, API REST) e, como fallback
 * defensivo (nao confirmado por execucao), uma string em formato
 * brasileiro "1.234.567,89".
 */
function paraNumero(valor) {
  if (typeof valor === 'number') return valor;
  if (typeof valor !== 'string') return NaN;

  const direto = Number(valor);
  if (Number.isFinite(direto)) return direto;

  const normalizado = valor.replace(/\./g, '').replace(',', '.');
  return Number(normalizado);
}

/**
 * Mapeia (periodicidade, periodo) para o rotulo de coluna esperado no
 * anexo, ja normalizado (sem ordinal, maiusculas, sem acento). Retorna
 * null para combinacoes sem mapeamento conhecido - nesse caso o
 * chamador deve tratar como indisponivel, nunca escolher uma coluna por
 * conta propria.
 */
function colunaEsperadaParaPeriodo({ inPeriodicidade, nrPeriodo }) {
  const mapaQuadrimestre = {
    1: 'ATE O 1 QUADRIMESTRE',
    2: 'ATE O 2 QUADRIMESTRE',
    3: 'ATE O 3 QUADRIMESTRE',
  };
  // Semestral: NAO confirmado por execucao real - por analogia ao padrao
  // "Ate o N Quadrimestre". Ver nota no cabecalho do arquivo.
  const mapaSemestre = {
    1: 'ATE O 1 SEMESTRE',
    2: 'ATE O 2 SEMESTRE',
  };

  if (inPeriodicidade === 'Q') return mapaQuadrimestre[nrPeriodo] ?? null;
  if (inPeriodicidade === 'S') return mapaSemestre[nrPeriodo] ?? null;
  return null;
}

/**
 * Busca os indicadores de Divida Consolidada Liquida de um municipio:
 * o percentual DCL/RCL calculado a partir das linhas brutas da coluna
 * do periodo consultado, e o percentual DCL/RCL ajustada extraido
 * diretamente da linha oficial, na mesma coluna.
 *
 * @param {string|number} codigoIbge
 * @returns {Promise<{percentualDclSobreRcl: object, percentualDclSobreRclAjustada: object}>}
 */
export async function buscarIndicadoresDividaConsolidada(codigoIbge) {
  const dataColeta = new Date().toISOString();

  let resultado;
  try {
    resultado = await buscarRgfMaisRecente(codigoIbge, NO_ANEXO);
  } catch (erro) {
    const indisponivelPorFalhaDeBusca = {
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
    return {
      percentualDclSobreRcl: { ...indisponivelPorFalhaDeBusca },
      percentualDclSobreRclAjustada: { ...indisponivelPorFalhaDeBusca },
    };
  }

  const base = {
    exercicio: resultado.periodoEncontrado.anExercicio,
    periodicidade: resultado.periodoEncontrado.inPeriodicidade,
    periodo: resultado.periodoEncontrado.nrPeriodo,
    fonte: `Siconfi - RGF, ${NO_ANEXO}`,
    dataColeta,
    urlOrigem: resultado.url,
  };

  const todasAsLinhas = resultado.linhas.map((l) => ({
    conta: l.conta,
    coluna: l.coluna,
    valor: l.valor,
  }));

  const colunaDoPeriodo = colunaEsperadaParaPeriodo(resultado.periodoEncontrado);

  if (colunaDoPeriodo === null) {
    const colunasDisponiveis = [...new Set(resultado.linhas.map((l) => l.coluna))];
    const indisponivelPorColunaDesconhecida = {
      ...base,
      status: 'indisponivel',
      valor: null,
      motivo:
        `Nao ha mapeamento de coluna conhecido para periodicidade ` +
        `"${resultado.periodoEncontrado.inPeriodicidade}", periodo ` +
        `${resultado.periodoEncontrado.nrPeriodo}. Colunas encontradas no anexo: ` +
        `${JSON.stringify(colunasDisponiveis)}.`,
      linhasCandidatas: todasAsLinhas,
    };
    return {
      percentualDclSobreRcl: { ...indisponivelPorColunaDesconhecida },
      percentualDclSobreRclAjustada: { ...indisponivelPorColunaDesconhecida },
    };
  }

  // --- 1) percentualDclSobreRcl: calculado a partir de DCL (III) e RCL (IV) brutas, na coluna do periodo ---

  const linhasDcl = resultado.linhas.filter((linha) => {
    const conta = normalizar(linha.conta);
    const coluna = normalizarColuna(linha.coluna);
    return (
      conta.includes('DIVIDA CONSOLIDADA LIQUIDA') &&
      !conta.includes('%') &&
      coluna.includes(colunaDoPeriodo)
    );
  });

  const linhasRcl = resultado.linhas.filter((linha) => {
    const conta = normalizar(linha.conta);
    const coluna = normalizarColuna(linha.coluna);
    return (
      conta.includes('RECEITA CORRENTE LIQUIDA') &&
      !conta.includes('AJUSTADA') &&
      !conta.includes('%') &&
      coluna.includes(colunaDoPeriodo)
    );
  });

  let percentualDclSobreRcl;

  if (linhasDcl.length !== 1 || linhasRcl.length !== 1) {
    const problemas = [];
    if (linhasDcl.length !== 1) {
      problemas.push(`linha de DCL na coluna "${colunaDoPeriodo}": ${linhasDcl.length} encontrada(s), esperava 1`);
    }
    if (linhasRcl.length !== 1) {
      problemas.push(`linha de RCL (nao ajustada) na coluna "${colunaDoPeriodo}": ${linhasRcl.length} encontrada(s), esperava 1`);
    }

    percentualDclSobreRcl = {
      ...base,
      status: 'indisponivel',
      valor: null,
      motivo:
        `Nao foi possivel calcular DCL/RCL porque faltou identificar com seguranca: ` +
        `${problemas.join('; ')}. O rotulo de conta ou coluna pode ter mudado neste exercicio.`,
      linhasCandidatas: todasAsLinhas,
    };
  } else {
    const linhaDcl = linhasDcl[0];
    const linhaRcl = linhasRcl[0];
    const dcl = paraNumero(linhaDcl.valor);
    const rcl = paraNumero(linhaRcl.valor);

    if (!Number.isFinite(dcl) || !Number.isFinite(rcl)) {
      percentualDclSobreRcl = {
        ...base,
        status: 'indisponivel',
        valor: null,
        motivo:
          `DCL ou RCL vieram com valor nao numerico ` +
          `(DCL="${linhaDcl.valor}", RCL="${linhaRcl.valor}").`,
        contaDcl: linhaDcl.conta,
        colunaDcl: linhaDcl.coluna,
        contaRcl: linhaRcl.conta,
        colunaRcl: linhaRcl.coluna,
      };
    } else if (rcl === 0) {
      percentualDclSobreRcl = {
        ...base,
        status: 'indisponivel',
        valor: null,
        motivo: 'RCL retornada como zero - divisao por zero, calculo nao realizado.',
        dcl,
        rcl,
        contaDcl: linhaDcl.conta,
        colunaDcl: linhaDcl.coluna,
        contaRcl: linhaRcl.conta,
        colunaRcl: linhaRcl.coluna,
      };
    } else {
      percentualDclSobreRcl = {
        ...base,
        status: 'ok',
        valor: (dcl / rcl) * 100,
        formula: 'DCL (III) / RCL (IV) * 100',
        dcl,
        rcl,
        contaDcl: linhaDcl.conta,
        colunaDcl: linhaDcl.coluna,
        contaRcl: linhaRcl.conta,
        colunaRcl: linhaRcl.coluna,
      };
    }
  }

  // --- 2) percentualDclSobreRclAjustada: extraido diretamente, sem calculo, na coluna do periodo ---

  const linhasAjustada = resultado.linhas.filter((linha) => {
    const conta = normalizar(linha.conta);
    const coluna = normalizarColuna(linha.coluna);
    return (
      conta.includes('DCL SOBRE A RCL') &&
      conta.includes('AJUSTADA') &&
      coluna.includes(colunaDoPeriodo)
    );
  });

  let percentualDclSobreRclAjustada;

  if (linhasAjustada.length !== 1) {
    percentualDclSobreRclAjustada = {
      ...base,
      status: 'indisponivel',
      valor: null,
      motivo:
        linhasAjustada.length === 0
          ? `Nenhuma linha "% da DCL sobre a RCL AJUSTADA" foi encontrada na coluna "${colunaDoPeriodo}".`
          : `${linhasAjustada.length} linhas correspondentes foram encontradas na coluna ` +
            `"${colunaDoPeriodo}" (esperava exatamente 1) - ambiguo demais para extrair automaticamente.`,
      linhasCandidatas: todasAsLinhas,
    };
  } else {
    const linha = linhasAjustada[0];
    const valorNumerico = paraNumero(linha.valor);

    if (!Number.isFinite(valorNumerico)) {
      percentualDclSobreRclAjustada = {
        ...base,
        status: 'indisponivel',
        valor: null,
        motivo: `A linha encontrada ("${linha.conta}" / "${linha.coluna}") tem valor nao numerico: ${JSON.stringify(linha.valor)}.`,
        conta: linha.conta,
        coluna: linha.coluna,
      };
    } else {
      percentualDclSobreRclAjustada = {
        ...base,
        status: 'ok',
        valor: valorNumerico,
        conta: linha.conta,
        coluna: linha.coluna,
      };
    }
  }

  return { percentualDclSobreRcl, percentualDclSobreRclAjustada };
}
