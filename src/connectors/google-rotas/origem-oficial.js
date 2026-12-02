/**
 * Requisicao do conector Google Routes SO para a URL exata da API usada hoje, e SEM seguir redirecionamentos.
 *
 * Regras (estritas, sem curinga):
 *   - so `https:`; host EXATO `routes.googleapis.com` (nao "qualquer subdominio de googleapis.com" nem de google.com);
 *     porta padrao; sem usuario/senha; sem espacos ou caracteres de controle;
 *   - caminho EXATO `/directions/v2:computeRoutes`, sem parametros de consulta (query) e sem fragmento: a unica URL
 *     aceita e a mesma que o conector ja usa (URL_COMPUTE_ROUTES, em index.js);
 *   - NENHUM redirecionamento e seguido (`redirect: 'manual'`, UMA unica requisicao por consulta). Qualquer resposta
 *     3xx (inclusive 304 e redirecionamento "opaco") encerra a consulta com um erro de mensagem FIXA: nao ha segunda
 *     requisicao, e o cabecalho `Location` nunca e lido, mostrado nem registrado.
 *
 * Por que nao seguir: cada requisicao ao Google pode contar na cota e na cobranca do Google, enquanto o contador local do
 * aplicativo conta 1 por consulta. Com no maximo UMA requisicao por consulta o uso fica previsivel e o contador local
 * continua coerente. O Google nao tem motivo para redirecionar essa chamada; se redirecionar, a consulta falha com
 * seguranca (e a tentativa conta, pois a requisicao saiu).
 *
 * A CHAVE DA API: este modulo nao a conhece. Quem chama passa os cabecalhos (incluindo `X-Goog-Api-Key`) e eles saem so
 * na requisicao inicial, a URL oficial exata ja validada; nunca vao a outro endereco, porque nao ha segunda requisicao.
 * A chave nunca e posta na URL, e as mensagens de erro mostram so `protocolo//host/caminho` ou o numero do status
 * (sem credenciais, parametros, cabecalhos nem destino de redirecionamento).
 *
 * Evidencia: a URL e fixa no codigo desde a etapa 6 e na documentacao oficial da Routes API
 * (https://developers.google.com/maps/documentation/routes). Nenhuma chamada real foi feita para escrever esta regra, e
 * nada alem dessa URL foi liberado.
 *
 * Este modulo nao importa nenhum outro conector.
 */

export const HOST_OFICIAL = 'routes.googleapis.com';
export const CAMINHO_PERMITIDO = '/directions/v2:computeRoutes';
export const URL_PERMITIDA = 'https://routes.googleapis.com/directions/v2:computeRoutes'; // = https + HOST_OFICIAL + CAMINHO_PERMITIDO (travado em teste)

/** A URL pedida nao e exatamente a URL oficial (nada foi enviado). */
export class ErroDeOrigemNaoPermitida extends Error {
  constructor(motivo, url) {
    super(`Endereço recusado (${motivo}): ${descreverSemSegredo(url)}. Só a API oficial do Google Routes é permitida.`);
    this.name = 'ErroDeOrigemNaoPermitida';
    this.motivo = motivo;
  }
}

/** O Google respondeu com 3xx. Mensagem FIXA: so o numero do status, nunca o destino (Location). */
export class ErroDeRedirecionamento extends Error {
  constructor(status) {
    super(`O Google respondeu com redirecionamento (HTTP ${Number.isInteger(status) ? status : '3xx'}). Redirecionamentos não são seguidos: a consulta foi encerrada, sem nova requisição.`);
    this.name = 'ErroDeRedirecionamento';
  }
}

/** Mostra a URL sem usuario/senha e sem parametros (para mensagens de erro). Nunca cabecalhos. */
function descreverSemSegredo(url) {
  try {
    const u = new URL(String(url));
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return 'endereço inválido';
  }
}

/** Devolve o objeto URL se for exatamente a URL permitida; senao, lanca ErroDeOrigemNaoPermitida. */
export function validarUrlOficial(url) {
  if (typeof url !== 'string' && !(url instanceof URL)) throw new ErroDeOrigemNaoPermitida('não é um endereço', url);
  const texto = String(url);
  if (/[\s\u0000-\u001F\u007F]/.test(texto)) throw new ErroDeOrigemNaoPermitida('caracteres inválidos', texto);
  let u;
  try {
    u = new URL(texto);
  } catch {
    throw new ErroDeOrigemNaoPermitida('endereço inválido', texto);
  }
  if (u.protocol !== 'https:') throw new ErroDeOrigemNaoPermitida('só https é aceito', texto);
  if (u.username || u.password) throw new ErroDeOrigemNaoPermitida('credenciais na URL não são aceitas', texto);
  if (u.hostname !== HOST_OFICIAL) throw new ErroDeOrigemNaoPermitida('domínio não permitido', texto);
  if (u.port !== '') throw new ErroDeOrigemNaoPermitida('porta não permitida', texto);
  if (u.pathname !== CAMINHO_PERMITIDO) throw new ErroDeOrigemNaoPermitida('caminho não permitido', texto);
  // Parametros e fragmento nao sao aceitos (a chave nunca pode viajar na URL). A igualdade final cobre "?" e "#" vazios.
  if (u.search !== '' || u.hash !== '' || u.href !== URL_PERMITIDA) throw new ErroDeOrigemNaoPermitida('parâmetros ou fragmento não são aceitos', texto);
  return u;
}

/**
 * UMA requisicao (POST, ou o metodo informado) a URL oficial exata, sem seguir redirecionamentos. Resposta 3xx = erro.
 * Os cabecalhos (com a chave) so saem nessa requisicao inicial.
 * @param {string} url
 * @param {{ method?: string, headers?: object, body?: string, signal?: AbortSignal, fetch?: typeof fetch }} [opcoes]
 */
export async function enviarParaOrigemOficial(url, { method, headers, body, signal, fetch: fetchFn = globalThis.fetch } = {}) {
  const alvo = validarUrlOficial(url);
  const resposta = await fetchFn(alvo.href, { method, headers, body, signal, redirect: 'manual' });
  const status = resposta?.status;
  if (resposta?.type === 'opaqueredirect' || (status >= 300 && status <= 399)) {
    await descartarCorpo(resposta); // o corpo de um redirecionamento nunca e usado
    throw new ErroDeRedirecionamento(status);
  }
  return resposta;
}

async function descartarCorpo(resposta) {
  try {
    await resposta?.body?.cancel?.();
  } catch {
    /* nada a fazer */
  }
}
