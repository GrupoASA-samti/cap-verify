/**
 * Conector: IBGE - indicador A, "Transferencias correntes (Percentual em relacao as receitas correntes
 * brutas realizadas)", CALCULADO a partir de dois componentes oficiais da API do IBGE.
 *
 * COMO E OBTIDO (decisao do usuario, 14/11/2026, apos a investigacao das fontes oficiais):
 *   formula: transferencias correntes brutas realizadas / total das receitas correntes brutas realizadas x 100
 *   numerador:   pesquisa 21 ("Financas publicas"), indicador 165612 "Transferencias correntes" (R$)
 *   denominador: pesquisa 21 ("Financas publicas"), indicador 28144  "Receitas orcamentarias brutas
 *                realizadas > Correntes" (R$)
 *   periodo: 2025 (publicado pelo IBGE em 30/07/2026); a fonte original e o Siconfi (Finbra), do Tesouro.
 *
 * O QUE ESTE CONECTOR NAO FAZ:
 *   - NAO afirma que a API devolveu o percentual pronto: para 2025 o indicador pronto (Panorama municipal,
 *     pesquisa 10058, indicador 60048) nao e servido pela API (a serie dele termina em 2024); o valor aqui e
 *     CALCULADO e identificado como tal. Em 2024 a mesma conta, feita com estes componentes, reproduziu o
 *     indicador publicado de todos os 5.415 municipios (diferenca maxima de 0,005 ponto, o arredondamento).
 *   - NAO troca o ano sozinho: se 2025 nao existir para o municipio, devolve "indisponivel" com o motivo.
 *     Nunca usa 2024 no lugar. Mudar o ano de referencia e decisao explicita (parametro `ano`).
 *   - NAO inventa, estima nem trata componente ausente como zero.
 *   - NAO e o indicador B ("Percentual das receitas oriundas de fontes externas"): esse segue pendente e
 *     independente; nada daqui o preenche.
 *
 * A API do IBGE usa o codigo municipal de 6 DIGITOS (sem o digito verificador): 2313302 -> 231330.
 *
 * Este conector NAO importa nenhum outro conector.
 */

import { buscarNaOrigemOficial, ErroDeOrigemNaoPermitida } from './origem-oficial.js';

export const PESQUISA = 21; // "Financas publicas"
export const ID_DO_NUMERADOR = 165612; // "Transferencias correntes"
export const ID_DO_DENOMINADOR = 28144; // "Receitas orcamentarias brutas realizadas > Correntes"
export const ANO_DE_REFERENCIA = 2025;

export const ROTULO_OFICIAL = 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)';
export const ROTULO_NA_API_DO_PANORAMA =
  'Transferências correntes brutas (Percentual em relação às receitas correntes brutas realizadas)';
export const FORMULA =
  'transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100';
export const ROTULO_DO_NUMERADOR = 'Transferências correntes';
export const ROTULO_DO_DENOMINADOR = 'Receitas orçamentárias brutas realizadas > Correntes (total das receitas correntes)';
export const METODO = 'calculado a partir dos componentes oficiais (a API do IBGE não fornece este percentual pronto para 2025)';
export const FONTE =
  'IBGE, Finanças públicas (pesquisa 21), componentes "Transferências correntes" e "Receitas correntes"; ' +
  'dados do Siconfi/Finbra, Tesouro Nacional. Percentual calculado aqui: ' + FORMULA;

const BASE_URL = 'https://servicodados.ibge.gov.br/api/v1/pesquisas';
const TEMPO_LIMITE_MS = 30_000;
const NUMERO_DECIMAL = /^\d+(\.\d+)?$/;

/** "2313302" -> "231330" (o codigo de 6 digitos que a API exige). So aceita 7 digitos. */
export function codigoDeSeisDigitos(codigoIbge) {
  const texto = String(codigoIbge ?? '').trim();
  return /^\d{7}$/.test(texto) ? texto.slice(0, 6) : null;
}

export function montarUrl(codigoDeSeis, ano) {
  return `${BASE_URL}/${PESQUISA}/periodos/${ano}/indicadores/${ID_DO_NUMERADOR}|${ID_DO_DENOMINADOR}/resultados/${codigoDeSeis}`;
}

/**
 * Le um componente da resposta. Devolve { valor } (numero) ou { motivo } (texto). Nunca decide por conta
 * propria: ausente, repetido ou nao numerico = motivo.
 */
function lerComponente(resposta, id, rotulo, codigoDeSeis, ano) {
  const blocos = resposta.filter((b) => b && Number(b.id) === id);
  if (blocos.length === 0) return { motivo: `a API não devolveu o componente "${rotulo}" (indicador ${id}) para ${ano}.` };
  if (blocos.length > 1) return { motivo: `a API devolveu o componente "${rotulo}" (indicador ${id}) mais de uma vez; não foi possível escolher com segurança.` };
  const entradas = (Array.isArray(blocos[0].res) ? blocos[0].res : []).filter((e) => e && String(e.localidade) === codigoDeSeis);
  if (entradas.length === 0) return { motivo: `o IBGE não tem o componente "${rotulo}" (indicador ${id}) para este município em ${ano}.` };
  if (entradas.length > 1) return { motivo: `a API devolveu mais de um valor para "${rotulo}" (indicador ${id}) neste município; não foi possível escolher com segurança.` };
  const bruto = entradas[0].res?.[String(ano)];
  const texto = typeof bruto === 'number' ? String(bruto) : typeof bruto === 'string' ? bruto.trim() : '';
  if (!NUMERO_DECIMAL.test(texto)) {
    const mostrado = bruto === undefined || bruto === null || texto === '' ? 'sem valor' : `valor não numérico ("${texto.slice(0, 20)}")`;
    return { motivo: `o componente "${rotulo}" (indicador ${id}) veio ${mostrado} em ${ano}.` };
  }
  const valor = Number(texto);
  if (!Number.isFinite(valor)) return { motivo: `o componente "${rotulo}" (indicador ${id}) não é um número válido em ${ano}.` };
  return { valor };
}

/**
 * Calcula o indicador A para um municipio e um ano.
 *
 * @param {string|number} codigoIbge codigo IBGE de 7 digitos
 * @param {{ ano?: number, fetch?: typeof fetch, timeoutMs?: number, agora?: () => Date }} [opcoes]
 * @returns {Promise<object>} NUNCA lanca por dado ausente ou invalido: devolve status "ok" ou "indisponivel".
 */
export async function buscarTransferenciasCorrentes(codigoIbge, { ano = ANO_DE_REFERENCIA, fetch: fetchFn = globalThis.fetch, timeoutMs = TEMPO_LIMITE_MS, agora = () => new Date() } = {}) {
  const codigoDeSeis = codigoDeSeisDigitos(codigoIbge);
  const anoValido = Number.isInteger(ano) && ano >= 2000 && ano <= 2100;
  const comum = {
    rotulo: ROTULO_OFICIAL,
    rotuloNaApiDoPanorama: ROTULO_NA_API_DO_PANORAMA,
    anoReferencia: anoValido ? ano : null,
    metodo: METODO,
    formula: FORMULA,
    unidade: '%',
    fonte: FONTE,
    codigoIbge: String(codigoIbge ?? ''),
    codigoNaApi: codigoDeSeis,
    pesquisa: PESQUISA,
    componentes: {
      numerador: { indicador: ID_DO_NUMERADOR, rotulo: ROTULO_DO_NUMERADOR, unidade: 'R$', valor: null },
      denominador: { indicador: ID_DO_DENOMINADOR, rotulo: ROTULO_DO_DENOMINADOR, unidade: 'R$', valor: null },
    },
    valor: null,
    dataColeta: agora().toISOString(),
    urlOrigem: null,
  };
  const indisponivel = (motivo, extra = {}) => ({ ...comum, ...extra, status: 'indisponivel', valor: null, motivo });

  if (!codigoDeSeis) return indisponivel('código IBGE inválido (use 7 dígitos). Nenhuma consulta foi feita.');
  if (!anoValido) return indisponivel('ano de referência inválido. Nenhuma consulta foi feita.');

  const url = montarUrl(codigoDeSeis, ano);
  const comUrl = { urlOrigem: url };

  let resposta;
  try {
    // So a origem oficial; redirecionamentos conferidos um a um (o fetch injetado continua valendo nos testes).
    resposta = await buscarNaOrigemOficial(url, { fetch: fetchFn, signal: AbortSignal.timeout(timeoutMs) });
  } catch (erro) {
    if (erro instanceof ErroDeOrigemNaoPermitida) {
      return indisponivel(`a resposta da API do IBGE foi recusada por segurança: ${erro.message} Não houve substituição por outro ano.`, comUrl);
    }
    return indisponivel(`não foi possível falar com a API do IBGE (${erro?.name === 'TimeoutError' ? 'tempo esgotado' : 'falha de rede'}). Não houve substituição por outro ano.`, comUrl);
  }
  if (!resposta.ok) {
    return indisponivel(`a API do IBGE respondeu HTTP ${resposta.status} para o período ${ano}. Não houve substituição por outro ano.`, comUrl);
  }

  let corpo;
  try {
    corpo = await resposta.json();
  } catch (erro) {
    if (erro?.name === 'SyntaxError') return indisponivel('a resposta da API do IBGE não está em JSON.', comUrl);
    return indisponivel(`não foi possível falar com a API do IBGE (${erro?.name === 'TimeoutError' ? 'tempo esgotado' : 'falha de rede'}). Não houve substituição por outro ano.`, comUrl);
  }
  if (!Array.isArray(corpo)) return indisponivel('a resposta da API do IBGE veio em formato inesperado.', comUrl);

  const numerador = lerComponente(corpo, ID_DO_NUMERADOR, ROTULO_DO_NUMERADOR, codigoDeSeis, ano);
  const denominador = lerComponente(corpo, ID_DO_DENOMINADOR, ROTULO_DO_DENOMINADOR, codigoDeSeis, ano);
  const componentes = {
    numerador: { ...comum.componentes.numerador, valor: numerador.valor ?? null },
    denominador: { ...comum.componentes.denominador, valor: denominador.valor ?? null },
  };
  const comComponentes = { ...comUrl, componentes };

  const faltas = [numerador.motivo, denominador.motivo].filter(Boolean);
  if (faltas.length > 0) {
    return indisponivel(`sem dado de ${ano} para calcular: ${faltas.join(' ')} Não houve substituição por outro ano.`, comComponentes);
  }
  if (!(denominador.valor > 0)) {
    return indisponivel(`o total das receitas correntes de ${ano} não é maior que zero (${denominador.valor}); o percentual não pode ser calculado.`, comComponentes);
  }
  if (numerador.valor > denominador.valor) {
    return indisponivel(`as transferências correntes (${numerador.valor}) são maiores que o total das receitas correntes (${denominador.valor}) em ${ano}; os componentes são incompatíveis e o percentual não foi calculado.`, comComponentes);
  }

  const exato = (numerador.valor / denominador.valor) * 100;
  return {
    ...comum,
    ...comComponentes,
    status: 'ok',
    motivo: null,
    valor: Math.round(exato * 100) / 100, // 2 casas, como o IBGE publica o indicador
    valorSemArredondar: exato,
  };
}
